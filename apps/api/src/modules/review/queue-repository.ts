import { createDb, schema } from "@bcai/db";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Bindings } from "../../env.js";
import type { QueueCandidate } from "./queue.js";

const { asset, assetVersion, campaign, campaignMember, checkRun, checkResult } = schema;

export async function readQueueCandidates(userId: string, env: Bindings): Promise<QueueCandidate[]> {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = createDb(env.DATABASE_URL);

  try {
    const latestRuns = db.selectDistinctOn([checkRun.checkType], {
      id: checkRun.id,
      checkType: checkRun.checkType,
      runStatus: checkRun.status,
    })
      .from(checkRun)
      .where(eq(checkRun.versionId, assetVersion.id))
      .orderBy(checkRun.checkType, desc(checkRun.round))
      .as("latest_runs");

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
          reviewDeadline: row.reviewDeadline === null ? null : new Date(row.reviewDeadline).toISOString(),
          channel: row.channel ?? "—",
          checkBands: { logo: "na", brand: "na", mas: "na" },
          escalated: row.escalated,
          inReviewSince: new Date(row.inReviewSince).toISOString(),
          preparedBy: row.preparedBy,
          status: row.status,
        };
        candidates.set(row.versionId, item);
      }
      if (row.checkType && row.runStatus === "succeeded" && row.band) {
        item.checkBands[row.checkType] = row.band;
      }
    }
    return [...candidates.values()];
  } finally {
    await close();
  }
}
