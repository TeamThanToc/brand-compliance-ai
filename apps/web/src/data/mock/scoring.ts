// Owner: M2 (Ownership.md). Prototype stand-in for the scoring routes (FR-SCORE-09 … 13, SCR-10):
// progress with the 2/4/8/15 s poll hint, and retry of the failed checks only.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { CHECK_ORDER } from "../../lib/copy";
import { call, fail, hasRole, isLatest, latestRuns, nowIso, readVersion, record, requireRole, requireUser, versionRef } from "./core";
import { publicVersion } from "./assets";
import { nextPollSeconds, startRuns } from "./scoring-sim";

export const scoringMock: Pick<DataAccessClient, "getScoringProgress" | "retryScoring"> = {
  getScoringProgress: (versionId) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v } = readVersion(s, u, versionId);
      const latest = latestRuns(s, versionId);
      const runs = CHECK_ORDER.map((ct) => latest[ct]).filter((r) => r !== undefined);
      // The schedule restarts with each round (submit or retry).
      const since = runs.reduce<string | null>((m, r) => (m && m > r.createdAt ? m : r.createdAt), null);
      return {
        versionId,
        versionStatus: v.status,
        runs,
        recommendedNextPollSeconds: v.status === "scoring" ? nextPollSeconds(since) : null,
      };
    }, 90),

  retryScoring: (versionId) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v, campaign } = readVersion(s, u, versionId);
      requireRole(s, u, campaign.id, ["maker", "admin"], "SCORING_RETRY", versionRef(s, v));
      if (!hasRole(s, u, campaign.id, "admin") && v.preparedBy !== u.id) fail("FORBIDDEN", "Only the preparer or a campaign Admin can retry.");
      if (v.status !== "scoring_failed") fail("INVALID_TRANSITION");
      if (!isLatest(s, v)) fail("INVALID_TRANSITION", "Only the latest version can be retried.");
      const runs = latestRuns(s, versionId);
      const failed = CHECK_ORDER.map((ct) => runs[ct]).filter((r) => r?.status === "failed");
      const round = Math.max(...failed.map((r) => r!.round)) + 1;
      for (const r of failed) startRuns(s, v, r!.packId, [r!.checkType], round);
      v.status = "scoring";
      v.statusChangedAt = nowIso();
      record(s, u, "SCORING_RETRIED", { ...versionRef(s, v), detail: { checks: failed.map((r) => r!.checkType), round } });
      return publicVersion(v);
    }),
};
