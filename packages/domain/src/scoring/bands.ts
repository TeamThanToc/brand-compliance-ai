// Owner: M2 (Ownership.md). Bands, effective band and the version's overall result (FR-SCORE-07, ADR-007, ADR-029).
// Pure functions shared with review (M3) and release (M4) through Ownership.md §6.
import type { Band, ResultBand } from "@bcai/contracts";

/** Worst to best: FAIL < REVIEW < PASS (FR-SCORE-07). */
export const BAND_ORDER: readonly ResultBand[] = ["fail", "review", "pass"];

/** Inclusive final-score range of each band (AI-ML.md §4.3, SRS.md §1.5). */
export const BAND_RANGES: Readonly<Record<ResultBand, readonly [min: number, max: number]>> = {
  fail: [0, 30],
  review: [31, 70],
  pass: [71, 100],
};

/** Band of a final score. The model's own band is never used. Throws on a score outside 0–100 or not an integer. */
export function bandFromScore(finalScore: number): ResultBand {
  if (!Number.isInteger(finalScore) || finalScore < 0 || finalScore > 100) {
    throw new RangeError(`final score must be an integer 0–100, got ${finalScore}`);
  }
  if (finalScore <= BAND_RANGES.fail[1]) return "fail";
  if (finalScore <= BAND_RANGES.review[1]) return "review";
  return "pass";
}

/** The worse of two bands. */
export function worseBand(a: ResultBand, b: ResultBand): ResultBand {
  return BAND_ORDER.indexOf(a) <= BAND_ORDER.indexOf(b) ? a : b;
}

/**
 * One check's outcome as the overall result sees it: the stored AI band (or `na`) and, after a Checker
 * override (FR-REVIEW-04), the band it was overridden to. An N/A check is confirmed, never overridden.
 */
export interface CheckOutcome {
  band: Band;
  overrideBand?: ResultBand | null;
}

/** The band that counts for a check: the override when there is one, else the AI band; null for N/A. */
export function effectiveBand(outcome: CheckOutcome): ResultBand | null {
  if (outcome.band === "na") return null;
  return outcome.overrideBand ?? outcome.band;
}

/** Overall result of a version: the lowest effective band among checks that are not N/A; null when all are N/A. */
export function overallResult(outcomes: readonly CheckOutcome[]): ResultBand | null {
  let overall: ResultBand | null = null;
  for (const o of outcomes) {
    const band = effectiveBand(o);
    if (band !== null) overall = overall === null ? band : worseBand(overall, band);
  }
  return overall;
}
