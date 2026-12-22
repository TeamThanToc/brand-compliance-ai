import type { ApiErrorCode, Band, Channel, CheckType, Decision, Intent, VersionStatus } from "@bcai/contracts";
import { ruleApplies, type ScoringRule } from "../scoring/runs.js";

/**
 * The rules a Checker must measure before approving a social or web asset: the pack's needs-manual rules that
 * apply to it (ADR-040). Taken from the pack, never from a campaign or file name.
 */
export function measurementRules<R extends ScoringRule>(rules: readonly R[], channel: Channel | null, intent: Intent | null): R[] {
  if (channel !== "social" && channel !== "web") return [];
  return rules.filter((r) => r.needsManual && ruleApplies(r, channel, intent ?? "unclear"));
}

export const REVIEW_CHECKS: readonly CheckType[] = ["logo", "brand", "mas"];

export type ReviewCheck = {
  band: Band | null;
  manualIds: string[];
  locked: boolean;
};

export type ReviewFacts = {
  status: VersionStatus;
  escalated: boolean;
  checks: Partial<Record<CheckType, ReviewCheck>>;
  decisions: readonly Pick<Decision, "kind" | "checkType">[];
  /** Codes of the rules that need a measurement by the Checker (`measurementRules`). */
  measurements?: readonly string[];
};

export type DecisionInput = {
  kind: Decision["kind"];
  expectedStatus: VersionStatus;
  checkType?: CheckType;
  toBand?: "pass" | "review";
  comment?: string;
  tickedManualFindingIds?: string[];
  confirmedRuleCodes?: string[];
};

type DecisionPlan = {
  comment: string | null;
  checkType?: CheckType;
  fromBand?: Band;
  toBand?: Band;
  manualIds?: string[];
  confirmedRuleCodes?: string[];
  status?: "approved" | "rejected";
  escalated?: boolean;
};

type Refusal = { error: ApiErrorCode; message?: string };

function approvalPlan(facts: ReviewFacts, input: DecisionInput, comment: string | null): DecisionPlan | Refusal {
  const issues: string[] = [];
  const required: string[] = [];
  const ticked = new Set(input.tickedManualFindingIds);
  for (const type of REVIEW_CHECKS) {
    const check = facts.checks[type];
    if (!check || check.band === null) {
      issues.push(`${type}: scoring is incomplete`);
      continue;
    }
    if (check.band === "fail") issues.push(`${type}: a FAIL still stands`);
    if (check.band === "na" && !facts.decisions.some((d) => d.kind === "confirm_na" && d.checkType === type)) {
      issues.push(`${type}: confirm N/A`);
    }
    required.push(...check.manualIds);
  }
  const missing = required.filter((id) => !ticked.has(id));
  if (missing.length > 0) issues.push(`unticked manual checks: ${missing.join(", ")}`);
  const measured = [...(facts.measurements ?? [])];
  const confirmed = new Set(input.confirmedRuleCodes);
  const unmeasured = measured.filter((code) => !confirmed.has(code));
  if (unmeasured.length > 0) issues.push(`confirm the manual check of ${unmeasured.join(", ")}`);
  if (facts.escalated) issues.push("resolve the open escalation");
  if (issues.length > 0) return { error: "VALIDATION_FAILED", message: `Approval blocked: ${issues.join("; ")}.` };
  return { comment, manualIds: required, ...(measured.length ? { confirmedRuleCodes: measured } : {}), status: "approved" };
}

export function planDecision(facts: ReviewFacts, input: DecisionInput, hasEvidence: boolean): DecisionPlan | Refusal {
  if (facts.status !== input.expectedStatus) return { error: "STALE_VERSION" };
  if (facts.status !== "in_review") return { error: "INVALID_TRANSITION" };

  const comment = input.comment?.trim() || null;
  const { checkType, toBand } = input;
  const check = checkType ? facts.checks[checkType] : undefined;

  switch (input.kind) {
    case "approve":
      return approvalPlan(facts, input, comment);

    case "confirm_na":
      if (!checkType || check?.band !== "na") return { error: "VALIDATION_FAILED", message: "Only an N/A check can be confirmed." };
      if (facts.decisions.some((d) => d.kind === "confirm_na" && d.checkType === checkType)) {
        return { error: "INVALID_TRANSITION", message: "N/A is already confirmed." };
      }
      return { comment, checkType, fromBand: "na", toBand: "na" };

    case "override":
      if (!checkType || !check || !toBand || (check.band !== "fail" && !(check.band === "review" && toBand === "pass"))) {
        return { error: "VALIDATION_FAILED", message: "Choose a higher band for a FAIL or REVIEW check." };
      }
      if (check.locked) return { error: "NOT_OVERRIDABLE" };
      if (!comment || comment.length < 20) return { error: "VALIDATION_FAILED", message: "Write a reason of at least 20 characters." };
      if (!hasEvidence) return { error: "VALIDATION_FAILED", message: "Attach one evidence file." };
      return { comment, checkType, fromBand: check.band, toBand };

    case "reject":
      if (!comment || comment.length < 10) return { error: "VALIDATION_FAILED", message: "Write a comment of at least 10 characters." };
      return { comment, status: "rejected", escalated: false };

    case "escalate":
      if (!comment) return { error: "VALIDATION_FAILED", message: "Write why you are escalating." };
      if (facts.escalated) return { error: "INVALID_TRANSITION", message: "The version is already escalated." };
      return { comment, escalated: true };

    case "resolve_escalation":
      if (!facts.escalated) return { error: "INVALID_TRANSITION", message: "The version is not escalated." };
      if (!comment) return { error: "VALIDATION_FAILED", message: "Write the answer to the escalation." };
      return { comment, escalated: false };
  }
}
