import { describe, expect, it } from "vitest";
import type { ScoringProgressResponse } from "@bcai/contracts";
import { nextProgressPollMs, settlementKey } from "./polling";

const progress = (versionStatus: ScoringProgressResponse["versionStatus"], recommendedNextPollSeconds: number | null): ScoringProgressResponse => ({
  versionId: "ver-1",
  versionStatus,
  runs: [],
  recommendedNextPollSeconds,
});

describe("scoring progress polling", () => {
  it("AC-SCORE-13.1 continues polling while scoring, recovers from transient errors, and stops once settled", () => {
    expect(nextProgressPollMs({ scoring: true, status: "pending", data: undefined })).toBe(2_000);
    expect(nextProgressPollMs({ scoring: true, status: "error", data: undefined })).toBe(8_000);
    expect(nextProgressPollMs({ scoring: true, status: "success", data: progress("scoring", 4) })).toBe(4_000);
    expect(nextProgressPollMs({ scoring: true, status: "success", data: progress("scoring", null) })).toBe(15_000);
    expect(nextProgressPollMs({ scoring: true, status: "success", data: progress("in_review", null) })).toBe(false);
    expect(nextProgressPollMs({ scoring: false, status: "success", data: progress("scoring", 2) })).toBe(false);
  });

  it("AC-SCORE-13.1 resets settlement key across Retry rounds via statusChangedAt", () => {
    const first = settlementKey("scoring", "2026-12-07T10:00:00Z", "scoring_failed");
    const afterRetry = settlementKey("scoring", "2026-12-07T10:05:00Z", "in_review");
    const secondRetry = settlementKey("scoring", "2026-12-07T10:10:00Z", "in_review");
    expect(first).toBe("2026-12-07T10:00:00Z:scoring_failed");
    expect(afterRetry).toBe("2026-12-07T10:05:00Z:in_review");
    expect(secondRetry).not.toBe(afterRetry);
    expect(settlementKey("scoring", "2026-12-07T10:10:00Z", "scoring")).toBeNull();
  });
});
