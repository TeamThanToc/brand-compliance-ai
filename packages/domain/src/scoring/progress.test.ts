// Owner: M2 (Ownership.md). The progress refresh schedule (FR-SCORE-13).
import { describe, expect, it } from "vitest";
import { checkProgress, nextPollSeconds } from "./index.js";

/** Requests a page makes in `seconds` while the version stays in `scoring`, following the schedule. */
function requestsIn(seconds: number): number[] {
  const at: number[] = [0]; // the page's first load
  let t = 0;
  for (;;) {
    t += nextPollSeconds("scoring", at.length - 1)!; // refreshes made so far, the first load aside
    if (t > seconds) return at;
    at.push(t);
  }
}

describe("progress refresh (FR-SCORE-13)", () => {
  it("AC-SCORE-13.2 given the refresh schedule, when 2 minutes pass, then no more than 15 refresh requests are made", () => {
    const times = requestsIn(120);
    expect(times.length).toBeLessThanOrEqual(15);
    expect(times.slice(0, 5)).toEqual([0, 2, 6, 14, 29]);
  });

  it("AC-SCORE-13.2 the gap grows 2, 4, 8 then stays at 15 s at most, and polling stops when the version leaves scoring", () => {
    expect([0, 1, 2, 3, 4, 20].map((n) => nextPollSeconds("scoring", n))).toEqual([2, 4, 8, 15, 15, 15]);
    expect(nextPollSeconds("in_review", 3)).toBeNull();
    expect(nextPollSeconds("scoring_failed", 0)).toBeNull();
  });

  it("AC-SCORE-13.2 every change is seen within 15 s: no gap is longer than 15 s", () => {
    const times = requestsIn(600);
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(15);
  });

  it("FR-SCORE-13 each run status maps to the state shown per check", () => {
    expect((["pending", "running", "succeeded", "failed", "na"] as const).map(checkProgress)).toEqual(["waiting", "running", "done", "failed", "na"]);
  });
});
