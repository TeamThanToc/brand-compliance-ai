// Owner: M2 (Ownership.md). Property tests for bands and the overall result (FR-SCORE-07, AI-ML.md §4.3).
// The input space is small enough to enumerate exhaustively, so every combination is checked, not a sample.
import { describe, expect, it } from "vitest";
import type { Band, ResultBand } from "@bcai/contracts";
import { BAND_ORDER, applyGates, bandFromScore, effectiveBand, overallResult, type CheckOutcome, type GateFinding } from "./index.js";

const BANDS: readonly Band[] = ["pass", "review", "fail", "na"];
const RESULT_BANDS: readonly ResultBand[] = ["pass", "review", "fail"];
const OVERRIDES: readonly (ResultBand | null)[] = [null, ...RESULT_BANDS];

/** Every outcome a check can have: N/A (never overridden) or an AI band with or without a Checker override. */
const OUTCOMES: readonly CheckOutcome[] = BANDS.flatMap((band): CheckOutcome[] =>
  band === "na" ? [{ band }] : OVERRIDES.map((overrideBand) => ({ band, overrideBand })),
);

const rank = (b: ResultBand) => BAND_ORDER.indexOf(b);

/** Reference model written independently of the implementation: sort and take the first. */
function expectedOverall(outcomes: readonly CheckOutcome[]): ResultBand | null {
  const effective = outcomes
    .filter((o) => o.band !== "na")
    .map((o) => o.overrideBand ?? (o.band as ResultBand))
    .sort((a, b) => rank(a) - rank(b));
  return effective[0] ?? null;
}

describe("overall result", () => {
  it("AC-SCORE-07.1 equals the lowest non-N/A band for every combination of three check outcomes", () => {
    let combinations = 0;
    for (const a of OUTCOMES)
      for (const b of OUTCOMES)
        for (const c of OUTCOMES) {
          const outcomes = [a, b, c];
          const overall = overallResult(outcomes);
          expect(overall).toBe(expectedOverall(outcomes));
          // The overall band is never better than any non-N/A check's effective band.
          for (const o of outcomes) {
            const eff = effectiveBand(o);
            if (eff !== null) expect(rank(overall!)).toBeLessThanOrEqual(rank(eff));
          }
          combinations++;
        }
    expect(combinations).toBe(OUTCOMES.length ** 3);
  });

  it("AC-SCORE-07.1 a version with all checks N/A has no overall band", () => {
    expect(overallResult([{ band: "na" }, { band: "na" }, { band: "na" }])).toBeNull();
    expect(overallResult([])).toBeNull();
  });

  it("AC-SCORE-07.1 uses the effective band after a Checker override, not the stored AI band", () => {
    expect(overallResult([{ band: "fail", overrideBand: "pass" }, { band: "pass" }, { band: "na" }])).toBe("pass");
    expect(overallResult([{ band: "pass", overrideBand: "review" }, { band: "pass" }, { band: "pass" }])).toBe("review");
  });

  it("AC-SCORE-07.1 orders bands FAIL < REVIEW < PASS", () => {
    expect(BAND_ORDER).toEqual(["fail", "review", "pass"]);
  });
});

describe("score gates", () => {
  /** Finding variants that matter to the gates; every subset of them is tried. */
  const VARIANTS: GateFinding[] = [
    { kind: "violation", severity: "blocking", quoteVerified: true, confidence: 0.9 },
    { kind: "violation", severity: "blocking", quoteVerified: true, confidence: 0.69 },
    { kind: "violation", severity: "blocking", quoteVerified: false, confidence: 1 },
    { kind: "violation", severity: "major", quoteVerified: true, confidence: 0.5 },
    { kind: "violation", severity: "minor", quoteVerified: true, confidence: 0.9 },
    { kind: "missing_evidence", severity: "major", quoteVerified: false, confidence: 0.9 },
    { kind: "manual_check", severity: "major", quoteVerified: false, confidence: 0.5 },
    { kind: "unreadable", severity: "minor", quoteVerified: false, confidence: 0.5 },
    { kind: "violation", severity: "major", quoteVerified: true, confidence: 1, measured: true },
  ];
  const SCORES = [0, 1, 10, 29, 30, 31, 50, 69, 70, 71, 85, 99, 100];
  const isG1 = (f: GateFinding) => f.kind === "violation" && f.quoteVerified && (f.measured === true || (f.severity === "blocking" && f.confidence >= 0.7));

  // Runs 79,872 combinations; under full-workspace parallel test load this can exceed Vitest's 5s default.
  it("AC-SCORE-05.3 for any combination of findings and raw scores the band matches the final score and a FAIL always has a verified blocking finding or a measured breach", { timeout: 20_000 }, () => {
    let cases = 0;
    for (let mask = 0; mask < 1 << VARIANTS.length; mask++) {
      const findings = VARIANTS.filter((_, i) => mask & (1 << i));
      for (const modelScore of SCORES)
        for (const uncertainty of ["low", "medium", "high"] as const)
          for (const suspectedInjection of [false, true])
            for (const unreadableAreas of [0, 2]) {
              const out = applyGates({ checkType: "brand", modelScore, findings, uncertainty, unreadableAreas, unnamedMark: false, suspectedInjection });
              expect(out.band).toBe(bandFromScore(out.finalScore));
              expect(out.modelScore).toBe(modelScore);
              if (out.band === "fail") expect(findings.some(isG1)).toBe(true);
              if (findings.some(isG1)) expect(out.band).toBe("fail");
              // A gate is listed only when the score moved; an untouched score lists none.
              if (out.finalScore === modelScore) expect(out.gatesApplied).toEqual([]);
              else expect(out.gatesApplied.length).toBeGreaterThan(0);
              // Any cap-to-70 condition keeps the check out of PASS.
              const capped = suspectedInjection || uncertainty === "high" || unreadableAreas > 0 || findings.some((f) => f.kind === "missing_evidence" || f.kind === "manual_check" || f.kind === "unreadable" || (f.kind === "violation" && f.severity === "major" && f.quoteVerified));
              if (capped) expect(out.band).not.toBe("pass");
              cases++;
            }
    }
    expect(cases).toBe(512 * SCORES.length * 12);
  });
});

describe("bands from the final score (AI-ML.md §4.3)", () => {
  it("AC-SCORE-07.1 every score 0–100 maps to exactly the band of its range: 0–30 FAIL, 31–70 REVIEW, 71–100 PASS", () => {
    for (let score = 0; score <= 100; score++) {
      const expected: ResultBand = score <= 30 ? "fail" : score <= 70 ? "review" : "pass";
      expect(bandFromScore(score)).toBe(expected);
    }
  });

  it("AC-SCORE-07.1 refuses a score outside 0–100 or not an integer", () => {
    for (const bad of [-1, 101, 50.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => bandFromScore(bad)).toThrow(RangeError);
    }
  });
});
