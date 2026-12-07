// Owner: M2 (Ownership.md). Property tests for bands and the overall result (FR-SCORE-07, AI-ML.md §4.3).
// The input space is small enough to enumerate exhaustively, so every combination is checked, not a sample.
import { describe, expect, it } from "vitest";
import type { Band, ResultBand } from "@bcai/contracts";
import { BAND_ORDER, bandFromScore, effectiveBand, overallResult, type CheckOutcome } from "./index.js";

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

describe("overall result (FR-SCORE-07)", () => {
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
