// Owner: M2 (Ownership.md). Score gates G1–G7: code turns the model's raw score into the final score and band
// (FR-SCORE-05, FR-SCORE-14, AI-ML.md §4.3, ADR-029). The model's own band is never used.
import type { CheckType, FindingKind, ResultBand, RuleSeverity, ScoreGate, Uncertainty } from "@bcai/contracts";
import { bandFromScore } from "./bands.js";

export interface GateFinding {
  kind: FindingKind;
  severity: RuleSeverity | null;
  quoteVerified: boolean;
  confidence: number;
  /** Concluded by code: a measurement (ADR-071) or the comparison with the claim register (ADR-072). */
  measured?: boolean;
}

export interface GateInput {
  checkType: CheckType;
  /** The model's raw score, 0–100. */
  modelScore: number;
  findings: readonly GateFinding[];
  uncertainty: Uncertainty;
  /** Number of areas the model reported as unreadable. */
  unreadableAreas: number;
  /** Check 01 found a mark it could not name. */
  unnamedMark: boolean;
  suspectedInjection: boolean;
}

export interface GateOutput {
  modelScore: number;
  finalScore: number;
  band: ResultBand;
  /** Every gate that changed the score, in gate order. */
  gatesApplied: ScoreGate[];
}

export const G1_MIN_CONFIDENCE = 0.7;
const FAIL_CAP = 30;
const REVIEW_CAP = 70;
const REVIEW_FLOOR = 31;

/** Proof of a breach: a verified blocking finding of the model, or a conclusion of code, whatever the rule's severity. */
export function isG1Finding(f: GateFinding): boolean {
  if (f.kind !== "violation" || !f.quoteVerified) return false;
  return f.measured === true || (f.severity === "blocking" && f.confidence >= G1_MIN_CONFIDENCE);
}

export function applyGates(input: GateInput): GateOutput {
  const { modelScore, findings } = input;
  if (!Number.isInteger(modelScore) || modelScore < 0 || modelScore > 100) throw new RangeError(`model score must be an integer 0–100, got ${modelScore}`);

  const g1 = findings.some(isG1Finding);
  const caps: [ScoreGate, number, boolean][] = [
    ["G1", FAIL_CAP, g1],
    ["G2", REVIEW_CAP, findings.some((f) => f.kind === "violation" && f.severity === "major" && f.quoteVerified)],
    ["G4", REVIEW_CAP, findings.some((f) => f.kind === "missing_evidence")],
    ["G5", REVIEW_CAP, findings.some((f) => f.kind === "manual_check")],
    [
      "G6",
      REVIEW_CAP,
      input.uncertainty === "high" || input.unreadableAreas > 0 || findings.some((f) => f.kind === "unreadable") || (input.checkType === "logo" && input.unnamedMark),
    ],
    ["G7", REVIEW_CAP, input.suspectedInjection || findings.some((f) => f.kind === "suspected_injection")],
  ];

  const active = caps.filter(([, , on]) => on);
  const ceiling = Math.min(100, ...active.map(([, cap]) => cap));
  let finalScore = Math.min(modelScore, ceiling);
  // Each binding gate is listed; G1 alone explains a FAIL, so the 70 caps are not listed beside it.
  const gatesApplied: ScoreGate[] = finalScore < modelScore ? active.filter(([, cap]) => cap === ceiling).map(([g]) => g) : [];

  // G3: no FAIL without proof.
  if (!g1 && finalScore < REVIEW_FLOOR) {
    finalScore = REVIEW_FLOOR;
    gatesApplied.push("G3");
  }
  gatesApplied.sort();
  return { modelScore, finalScore, band: bandFromScore(finalScore), gatesApplied };
}
