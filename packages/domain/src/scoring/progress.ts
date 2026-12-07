// Owner: M2 (Ownership.md). Scoring progress without tight polling (FR-SCORE-13, Architecture.md §11).
import type { RunStatus, VersionStatus } from "@bcai/contracts";

/** Refresh steps in seconds: 2, then 4, then 8, then 15 at most. */
export const POLL_STEPS_SECONDS: readonly number[] = [2, 4, 8, 15];

/**
 * Seconds until the next progress request, given how many refreshes were already made (the first load aside) while the version is
 * `scoring`; null once it has left `scoring` (polling stops).
 */
export function nextPollSeconds(versionStatus: VersionStatus, requestsMade: number): number | null {
  if (versionStatus !== "scoring") return null;
  return POLL_STEPS_SECONDS[Math.min(Math.max(requestsMade, 0), POLL_STEPS_SECONDS.length - 1)]!;
}

/** What the screen shows per check (FR-SCORE-13): waiting, running, done (with its band), failed or N/A. */
export type CheckProgress = "waiting" | "running" | "done" | "failed" | "na";

export function checkProgress(status: RunStatus): CheckProgress {
  switch (status) {
    case "pending":
      return "waiting";
    case "running":
      return "running";
    case "succeeded":
      return "done";
    case "failed":
      return "failed";
    case "na":
      return "na";
  }
}
