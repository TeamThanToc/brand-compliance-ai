// Owner: M6 (Ownership.md). Which rules the pack editor can offer (FR-RULE-05). One guideline that cannot be read must
// not close the whole page: its rules are left out, it is named on the screen, and only the packs that hold rules the
// screen cannot show stay closed, because a new version made from them would lose those rules without a word.
import type { Guideline, Rule, RulePack } from "@bcai/contracts";

export interface GuidelineRead {
  guideline: Pick<Guideline, "id" | "code" | "versionLabel">;
  /** Null while it loads or when it failed. */
  rules: readonly Rule[] | null;
  failed: boolean;
}

export function packRules(reads: readonly GuidelineRead[]) {
  const rules = reads.flatMap((r) => r.rules ?? []);
  const known = new Set(rules.map((r) => r.id));
  const unreadable = reads.filter((r) => r.failed && !r.rules).map((r) => `${r.guideline.code} ${r.guideline.versionLabel}`);
  return {
    rules,
    /** Every guideline has answered, with its rules or with an error. */
    settled: reads.every((r) => r.rules !== null || r.failed),
    unreadable,
    /** Whether a new version can start from this pack without losing a rule. */
    canStartFrom: (pack: Pick<RulePack, "ruleIds">) => unreadable.length === 0 || pack.ruleIds.every((id) => known.has(id)),
  };
}
