import type { EscalationItem } from "@bcai/contracts";
import { schema, type Db } from "@bcai/db";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Bindings } from "../../env.js";
import { toIsoUtc, withReviewDb } from "./review-db.js";

const { asset, assetVersion, campaign, campaignMember, decision, user } = schema;

export async function queryEscalations(db: Pick<Db, "select">, userId: string): Promise<EscalationItem[]> {
  const latestEscalation = db.select({
    actorId: decision.actorId,
    comment: decision.comment,
    createdAt: decision.createdAt,
  }).from(decision)
    .where(and(eq(decision.versionId, assetVersion.id), eq(decision.kind, "escalate")))
    .orderBy(desc(decision.createdAt), desc(decision.id)).limit(1).as("latest_escalation");

  const rows = await db.select({
    versionId: assetVersion.id,
    versionNo: assetVersion.versionNo,
    assetRef: asset.displayId,
    campaignId: campaign.id,
    campaignName: campaign.name,
    escalatedById: latestEscalation.actorId,
    escalatedByName: user.displayName,
    comment: latestEscalation.comment,
    escalatedAt: latestEscalation.createdAt,
  }).from(assetVersion)
    .innerJoin(asset, eq(assetVersion.assetId, asset.id))
    .innerJoin(campaign, eq(asset.campaignId, campaign.id))
    .innerJoin(campaignMember, and(
      eq(campaignMember.campaignId, campaign.id),
      eq(campaignMember.userId, userId),
      eq(campaignMember.role, "admin"),
    ))
    .innerJoinLateral(latestEscalation, sql`true`)
    .innerJoin(user, eq(user.id, latestEscalation.actorId))
    .where(and(eq(assetVersion.status, "in_review"), eq(assetVersion.escalated, true)))
    .orderBy(latestEscalation.createdAt, assetVersion.id);

  return rows.map(({ versionNo, assetRef, escalatedAt, comment, ...row }) => ({
    ...row,
    displayRef: `${assetRef} v${versionNo}`,
    escalatedAt: toIsoUtc(escalatedAt),
    comment: comment ?? "",
  }));
}

export const readEscalations = (env: Bindings, userId: string) =>
  withReviewDb(env, (db) => queryEscalations(db, userId));
