// Owner: M2 (Ownership.md). Unit tests of the recovery rules (FR-SCORE-08, FR-SCORE-09, FR-SCORE-10).
import { describe, expect, it } from "vitest";
import { planRetry, retryDelayMs, watchdogTimeouts, type RunState } from "./index.js";

describe("retry back-off (FR-SCORE-08)", () => {
  it("FR-SCORE-08 waits about 10 s then 40 s, within ± 20 % jitter", () => {
    expect(retryDelayMs(1, { random: () => 0 })).toBe(8_000);
    expect(retryDelayMs(1, { random: () => 1 })).toBe(12_000);
    expect(retryDelayMs(2, { random: () => 0.5 })).toBe(40_000);
    expect(retryDelayMs(2, { random: () => 0 })).toBe(32_000);
    expect(retryDelayMs(2, { random: () => 1 })).toBe(48_000);
  });

  it("FR-SCORE-08 a 429 retry hint wins and is never shortened", () => {
    expect(retryDelayMs(1, { retryAfterMs: 20_000, random: () => 0 })).toBe(20_000);
    expect(retryDelayMs(2, { retryAfterMs: 1_500 })).toBe(1_500);
  });
});

const run = (id: string, checkType: RunState["checkType"], status: RunState["status"], round = 1): RunState => ({ id, checkType, status, round });

describe("watchdog (FR-SCORE-09)", () => {
  it("FR-SCORE-09 fails every unfinished run of a version still scoring, and nothing once it has settled", () => {
    const runs = [run("a", "logo", "succeeded"), run("b", "brand", "running"), run("c", "mas", "pending")];
    expect(watchdogTimeouts("scoring", runs)).toEqual(["b", "c"]);
    expect(watchdogTimeouts("in_review", runs)).toEqual([]);
  });
});

describe("Retry by a person (FR-SCORE-10)", () => {
  it("FR-SCORE-10 only the failed checks run again, in the next round", () => {
    const runs = [run("a", "logo", "succeeded"), run("b", "brand", "failed"), run("c", "mas", "succeeded")];
    expect(planRetry({ versionStatus: "scoring_failed", isLatest: true, runs })).toEqual({ ok: true, checks: ["brand"], round: 2 });
  });

  it("FR-SCORE-10 a version that is not the latest or not scoring_failed is refused with INVALID_TRANSITION", () => {
    const runs = [run("b", "brand", "failed")];
    expect(planRetry({ versionStatus: "scoring_failed", isLatest: false, runs })).toEqual({ ok: false, code: "INVALID_TRANSITION" });
    expect(planRetry({ versionStatus: "in_review", isLatest: true, runs })).toEqual({ ok: false, code: "INVALID_TRANSITION" });
  });

  it("FR-SCORE-10 a second retry looks at the latest round only", () => {
    const runs = [run("a1", "brand", "failed", 1), run("a2", "brand", "failed", 2), run("b", "logo", "succeeded", 1)];
    expect(planRetry({ versionStatus: "scoring_failed", isLatest: true, runs })).toEqual({ ok: true, checks: ["brand"], round: 3 });
  });
});
