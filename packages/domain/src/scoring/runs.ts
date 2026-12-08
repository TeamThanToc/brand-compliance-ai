// Owner: M2 (Ownership.md). Which checks run at Submit and with which rules (FR-SCORE-01, AI-ML.md §4.1, ADR-039).
// M1's Submit calls resolveRuns() inside its transaction and inserts one check_run per entry.
import type { Channel, CheckType, Intent, RuleAppliesTo, RuleSeverity, RuleStatus } from "@bcai/contracts";

/** The fields of a rule the scoring path needs (`rule` table, Data.md §3.2). */
export interface ScoringRule {
  id: string;
  code: string;
  checkType: CheckType;
  status: RuleStatus;
  appliesTo: RuleAppliesTo;
  /** Empty means every channel. */
  channels: readonly Channel[];
  /** Empty means every intent. */
  intents: readonly Intent[];
  severity: RuleSeverity;
  needsManual: boolean;
  standardText: string;
  title?: string;
  howToCheck?: string | null;
}

export const CHECK_TYPES: readonly CheckType[] = ["logo", "brand", "mas"];

export const BRAND_IDENTITY_NA_REASON = "No product, rate or claim (brand identity)";
export const NO_RULE_NA_REASON = "No rule in the pack applies to this channel and intent";
export const FSG03_SCOPE_NOTE = "FSG-03 formally covers digital media; applied to all channels by client decision";
/** Evidence of the scope finding added to every result when the intent is unclear (NF-AD-01). */
export const UNCLEAR_SCOPE_EVIDENCE = "Intent is unclear: confirm which rules apply to this asset (NF-AD-01).";

/** Channels FSG-03 does not formally cover, so Check 03 carries the scope note there (ADR-039). */
const NON_DIGITAL: readonly Channel[] = ["print", "event"];

export interface PlannedRun {
  checkType: CheckType;
  status: "pending" | "na";
  naReason: string | null;
  /** Shown with the result (FR-SCORE-01, FR-SCORE-06). */
  scopeNote: string | null;
  /** Applicable rules, sent to the model for this check. Empty for N/A. */
  rules: ScoringRule[];
}

export interface RunPlan {
  runs: PlannedRun[];
  /** Intent `unclear`: every result gets a scope `manual_check` finding. */
  scopeManualCheck: boolean;
}

/** True when the rule is scored for an asset on this channel with this intent. */
export function ruleApplies(rule: ScoringRule, channel: Channel, intent: Intent): boolean {
  if (rule.status !== "approved" || rule.appliesTo !== "asset") return false;
  if (rule.channels.length > 0 && !rule.channels.includes(channel)) return false;
  // Intent `unclear` sends every check through with all its rules (AI-ML.md §4.1).
  if (intent !== "unclear" && rule.intents.length > 0 && !rule.intents.includes(intent)) return false;
  return true;
}

/** One planned run per check, from the rules of the pack mapped to the version's channel. */
export function resolveRuns(input: { channel: Channel; intent: Intent; claimCount: number; rules: readonly ScoringRule[] }): RunPlan {
  const { channel, intent, claimCount } = input;
  const runs = CHECK_TYPES.map((checkType): PlannedRun => {
    const scopeNote = checkType === "mas" && NON_DIGITAL.includes(channel) ? FSG03_SCOPE_NOTE : null;
    if (checkType === "mas" && intent === "brand_identity" && claimCount === 0) {
      return { checkType, status: "na", naReason: BRAND_IDENTITY_NA_REASON, scopeNote: null, rules: [] };
    }
    const rules = input.rules.filter((r) => r.checkType === checkType && ruleApplies(r, channel, intent));
    if (rules.length === 0) return { checkType, status: "na", naReason: NO_RULE_NA_REASON, scopeNote: null, rules: [] };
    return { checkType, status: "pending", naReason: null, scopeNote, rules };
  });
  return { runs, scopeManualCheck: intent === "unclear" };
}
