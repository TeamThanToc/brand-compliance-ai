// Owner: M2 (Ownership.md). Unit tests of the recovery rules (FR-SCORE-08, FR-SCORE-09, FR-SCORE-10).
import { describe, expect, it } from "vitest";
import { MAX_RUN_ATTEMPTS, RETRY_BASE_MS, RETRY_JITTER, WATCHDOG_DELAY_MS, planRetry, retryDelayMs, watchdogTimeouts, type RunState } from "./index.js";

describe("retry back-off", () => {
  it("waits about 10 s then 40 s, within ± 20 % jitter", () => {
    expect(retryDelayMs(1, { random: () => 0 })).toBe(8_000);
    expect(retryDelayMs(1, { random: () => 1 })).toBe(12_000);
    expect(retryDelayMs(2, { random: () => 0.5 })).toBe(40_000);
    expect(retryDelayMs(2, { random: () => 0 })).toBe(32_000);
    expect(retryDelayMs(2, { random: () => 1 })).toBe(48_000);
  });

  it("AC-SCORE-08.5 waits longer each time, about 80 s then 120 s, and ends well before the watchdog", () => {
    expect(retryDelayMs(3, { random: () => 0.5 })).toBe(80_000);
    expect(retryDelayMs(4, { random: () => 0.5 })).toBe(120_000);
    expect(RETRY_BASE_MS).toHaveLength(MAX_RUN_ATTEMPTS - 1);
    const longest = RETRY_BASE_MS.reduce((sum, ms) => sum + ms, 0) * (1 + RETRY_JITTER);
    expect(longest).toBeLessThanOrEqual(WATCHDOG_DELAY_MS / 2);
  });

  it("a 429 retry hint wins and is never shortened", () => {
    expect(retryDelayMs(1, { retryAfterMs: 20_000, random: () => 0 })).toBe(20_000);
    expect(retryDelayMs(2, { retryAfterMs: 1_500 })).toBe(1_500);
  });
});

const run = (id: string, checkType: RunState["checkType"], status: RunState["status"], round = 1): RunState => ({ id, checkType, status, round });

describe("watchdog", () => {
  it("fails every unfinished run of a version still scoring, and nothing once it has settled", () => {
    const runs = [run("a", "logo", "succeeded"), run("b", "brand", "running"), run("c", "mas", "pending")];
    expect(watchdogTimeouts("scoring", runs)).toEqual(["b", "c"]);
    expect(watchdogTimeouts("in_review", runs)).toEqual([]);
  });
});

describe("Retry by a person", () => {
  it("only the failed checks run again, in the next round", () => {
    const runs = [run("a", "logo", "succeeded"), run("b", "brand", "failed"), run("c", "mas", "succeeded")];
    expect(planRetry({ versionStatus: "scoring_failed", isLatest: true, runs })).toEqual({ ok: true, checks: ["brand"], round: 2 });
  });

  it("a version that is not the latest or not scoring_failed is refused with INVALID_TRANSITION", () => {
    const runs = [run("b", "brand", "failed")];
    expect(planRetry({ versionStatus: "scoring_failed", isLatest: false, runs })).toEqual({ ok: false, code: "INVALID_TRANSITION" });
    expect(planRetry({ versionStatus: "in_review", isLatest: true, runs })).toEqual({ ok: false, code: "INVALID_TRANSITION" });
  });

  it("a second retry looks at the latest round only", () => {
    const runs = [run("a1", "brand", "failed", 1), run("a2", "brand", "failed", 2), run("b", "logo", "succeeded", 1)];
    expect(planRetry({ versionStatus: "scoring_failed", isLatest: true, runs })).toEqual({ ok: true, checks: ["brand"], round: 3 });
  });
});
