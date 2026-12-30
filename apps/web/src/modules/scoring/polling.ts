// Owner: M2 (Ownership.md). Polling interval and settlement tracking for SCR-10 (FR-SCORE-13).
import type { ScoringProgressResponse } from "@bcai/contracts";

export function nextProgressPollMs(input: {
  scoring: boolean;
  status: "pending" | "error" | "success";
  data: ScoringProgressResponse | undefined;
}): number | false {
  if (!input.scoring) return false;
  if (input.status === "error") return 8_000;
  if (!input.data) return 2_000;
  if (input.data.versionStatus !== "scoring") return false;
  return (input.data.recommendedNextPollSeconds ?? 15) * 1000;
}

/** Unique key per scoring round + settled status so Retry always reloads the page when scoring finishes again. */
export function settlementKey(versionStatus: string, statusChangedAt: string, polledStatus: string | undefined): string | null {
  if (versionStatus !== "scoring" || !polledStatus || polledStatus === "scoring") return null;
  return `${statusChangedAt}:${polledStatus}`;
}

/** Intervals pause in a hidden tab: read again as soon as the person comes back, so it never stays "Running". */
export const progressRefetch = { refetchOnWindowFocus: "always" } as const;
