import { schema } from "@bcai/db";
import { and, desc, eq, gte, ne, sql } from "drizzle-orm";
import type { Bindings } from "../../env.js";
import type { QueueCandidate } from "./queue.js";
import { toIsoUtc, withReviewDb } from "./review-db.js";

const { asset, assetVersion, campaign, campaignMember, checkRun, checkResult, decision } = schema;

export async function readQueueCandidates(userId: string, env: Bindings): Promise<QueueCandidate[]> {
  return withReviewDb(env, async (db) => {
    const latestRuns = db.selectDistinctOn([checkRun.checkType], {
      id: checkRun.id,
      checkType: checkRun.checkType,
      runStatus: checkRun.status,
    })
      .from(checkRun)
      .where(eq(checkRun.versionId, assetVersion.id))
      .orderBy(checkRun.checkType, desc(checkRun.round))
      .as("latest_runs");

    const latestOverride = db.select({ toBand: decision.toBand }).from(decision)
      .where(and(
        eq(decision.versionId, assetVersion.id),
        eq(decision.kind, "override"),
        eq(decision.checkType, latestRuns.checkType),
        gte(decision.createdAt, checkResult.createdAt),
      ))
      .orderBy(desc(decision.createdAt), desc(decision.id)).limit(1).as("queue_override");

    const rows = await db.select({
      versionId: assetVersion.id,
      versionNo: assetVersion.versionNo,
      status: assetVersion.status,
      preparedBy: assetVersion.preparedBy,
      assetId: asset.id,
      assetRef: asset.displayId,
      assetName: asset.name,
      campaignId: campaign.id,
      campaignName: campaign.name,
      reviewDeadline: campaign.reviewDeadline,
      channel: assetVersion.channel,
      escalated: assetVersion.escalated,
      inReviewSince: assetVersion.statusChangedAt,
      checkType: latestRuns.checkType,
      runStatus: latestRuns.runStatus,
      band: checkResult.band,
      overrideBand: latestOverride.toBand,
    })
      .from(assetVersion)
      .innerJoin(asset, eq(asset.id, assetVersion.assetId))
      .innerJoin(campaign, eq(campaign.id, asset.campaignId))
      // Local Checker-role lookup until M5's shared permission matrix lands (#6).
      .innerJoin(campaignMember, and(
        eq(campaignMember.campaignId, campaign.id),
        eq(campaignMember.userId, userId),
        eq(campaignMember.role, "checker"),
      ))
      .leftJoinLateral(latestRuns, sql`true`)
      .leftJoin(checkResult, eq(checkResult.runId, latestRuns.id))
      .leftJoinLateral(latestOverride, sql`true`)
      .where(and(eq(assetVersion.status, "in_review"), ne(assetVersion.preparedBy, userId)));

    const candidates = new Map<string, QueueCandidate>();
    for (const row of rows) {
      let item = candidates.get(row.versionId);
      if (!item) {
        item = {
          versionId: row.versionId,
          displayRef: `${row.assetRef} v${row.versionNo}`,
          assetId: row.assetId,
          assetName: row.assetName,
          campaignId: row.campaignId,
          campaignName: row.campaignName,
          reviewDeadline: row.reviewDeadline === null ? null : toIsoUtc(row.reviewDeadline),
          channel: row.channel ?? "—",
          checkBands: { logo: "na", brand: "na", mas: "na" },
          escalated: row.escalated,
          inReviewSince: toIsoUtc(row.inReviewSince),
          preparedBy: row.preparedBy,
          status: row.status,
        };
        candidates.set(row.versionId, item);
      }
      if (row.checkType && row.runStatus === "succeeded" && row.band) {
        item.checkBands[row.checkType] = row.overrideBand ?? row.band;
      }
    }
    return [...candidates.values()];
  });
}
