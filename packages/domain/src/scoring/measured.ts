// Deterministic measurements taken in the browser at Submit, applied on top of the model's result (ADR-071).
// Pure: which rules count comes from the run's rule pack, never from a file or campaign.
import type { CheckType, ResultBand, RuleSeverity, ScoreGate } from "@bcai/contracts";
import { bandFromScore } from "./bands.js";

export interface Measurement {
  rule: string;
  band: "fail" | "review";
  evidence: string;
  page: number;
}

export interface MeasuredRule {
  id: string;
  code: string;
  checkType: CheckType;
  severity: RuleSeverity;
}

export interface MeasuredResult {
  finalScore: number;
  band: ResultBand;
  gatesApplied: ScoreGate[];
  reason: string;
}

export function applyMeasured<R extends MeasuredResult>(
  checkType: CheckType,
  result: R,
  findings: readonly { ruleId: string | null; evidence: string }[],
  measurements: readonly Measurement[],
  rules: readonly MeasuredRule[],
) {
  const hits = measurements.flatMap((m) => {
    const rule = rules.find((r) => r.code === m.rule && r.checkType === checkType);
    if (!rule || findings.some((f) => f.ruleId === rule.id && f.evidence === m.evidence)) return [];
    return [{ m, rule }];
  });
  if (!hits.length) return { result, added: [] };

  const failed = hits.some(({ m }) => m.band === "fail");
  const cap = failed ? 30 : 70;
  let { finalScore, gatesApplied } = result;
  if (finalScore > cap) {
    finalScore = cap;
    // G1 is "FAIL with proof"; a measurement is that proof, so the G3 floor no longer applies.
    gatesApplied = [...gatesApplied.filter((g) => g !== "G3"), failed ? "G1" as const : "G5" as const].sort();
  }
  const note = hits.map(({ m, rule }) => `Measured: ${rule.code} ${m.evidence}`).join(" ");
  const added = hits.map(({ m, rule }) => ({
    kind: m.band === "fail" ? "violation" as const : "manual_check" as const,
    ruleId: rule.id,
    ruleCode: rule.code,
    quote: null,
    quoteVerified: false,
    evidence: m.evidence,
    page: m.page,
    region: { x: 0, y: 0, width: 1, height: 1, label: `Page ${m.page}` },
    severity: rule.severity,
    confidence: 1,
  }));
  return { result: { ...result, finalScore, band: bandFromScore(finalScore), gatesApplied, reason: `${note} ${result.reason}` }, added };
}
