import { discardBlock } from "../../../../../packages/domain/src/assets/draft-policy.js";
import { schema, uuidv7, type Db } from "@bcai/db";
import { and, eq, like, ne } from "drizzle-orm";
import type { Role } from "@bcai/contracts";
import type { Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { latestVersion, publicVersion, readAsset, readVersion, uploadBlock, type AssetQuery } from "./data.js";
import { parseUploadHeaders, writeUpload, type UploadBucket } from "./upload.js";

export interface AssetBucket extends UploadBucket {
  delete(key: string): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>;
}

interface Audit {
  user: Session;
  roles: Role[];
  requestId: string;
  campaignId: string;
  assetId: string;
  versionId: string;
}

export async function recordAssetEvent(
  tx: AssetQuery,
  context: Audit,
  action: string,
  extra: { reason?: string | null; fileSha256?: string; detail?: Record<string, unknown> } = {},
) {
  // Keep this adapter local until M4's shared recordEvent() is available.
  const { user, roles, ...ids } = context;
  await tx.insert(schema.auditEvent).values({
    ...ids,
    ...extra,
    actorId: user.userId,
    actorRoles: user.orgRole === "org_admin" ? [...roles, "org_admin"] : roles,
    action,
    outcome: "ok",
  });
}

async function uploadKey(userId: string, assetId: string, idempotencyKey: string) {
  const input = new TextEncoder().encode(JSON.stringify(["assets/upload/v1", userId, assetId, idempotencyKey]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  const hex = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  // This opaque identifier is the final component of the private object key, so the version row records the request identity.
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

function violatesInFlightIndex(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("constraint" in error && error.constraint === "asset_version_in_flight_uq") return true;
  return "cause" in error && error.cause !== error && violatesInFlightIndex(error.cause);
}

async function notifySuperseded(
  tx: AssetQuery,
  actor: Session,
  context: { campaignId: string; assetId: string; versionId: string; displayId: string; previous: number; current: number },
) {
  const admins = await tx.select({ userId: schema.campaignMember.userId }).from(schema.campaignMember)
    .where(and(
      eq(schema.campaignMember.campaignId, context.campaignId),
      eq(schema.campaignMember.role, "admin"),
      ne(schema.campaignMember.userId, actor.userId),
    ));
  if (admins.length === 0) return;
  const payload = {
    title: "Approval superseded",
    message: context.displayId + " v" + context.previous + " was superseded by v" + context.current + ".",
    targetUrl: "/campaigns/" + context.campaignId + "/assets/" + context.assetId + "/versions/" + context.versionId,
    versionId: context.versionId,
  };
  // Write the in-app outbox entry in this transaction until M5's notify() adapter lands.
  await tx.insert(schema.notification).values(admins.map(({ userId }) => ({
    userId,
    kind: "approval_superseded" as const,
    payload,
  })));
}

export async function uploadVersion(
  db: Db,
  bucket: AssetBucket,
  actor: Session,
  assetId: string,
  request: Request,
  now: Date,
  requestId: string,
) {
  const upload = parseUploadHeaders(request);
  const keySuffix = await uploadKey(actor.userId, assetId, upload.idempotencyKey);
  let uploadedKey: string | undefined;
  return db.transaction(async (tx) => {
    const { asset, campaign, roles } = await readAsset(tx, actor, assetId, { lock: true });
    if (!roles.includes("maker")) throw new ApiFailure("FORBIDDEN");

    const [previousRequest] = await tx.select().from(schema.assetVersion).where(and(
      eq(schema.assetVersion.assetId, assetId),
      eq(schema.assetVersion.preparedBy, actor.userId),
      like(schema.assetVersion.r2Key, "%/" + keySuffix),
    )).limit(1);
    if (previousRequest) return publicVersion(previousRequest, asset);

    const previous = await latestVersion(tx, assetId);
    const blocked = uploadBlock(roles, campaign, previous, now);
    if (blocked) throw new ApiFailure(blocked);
    const versionId = uuidv7();
    const versionNo = asset.versionCounter + 1;
    const r2Key = ["assets", campaign.id, assetId, versionId, keySuffix].join("/");
    uploadedKey = r2Key;
    await writeUpload(bucket, r2Key, request, upload);

    const [version] = await tx.insert(schema.assetVersion).values({
      id: versionId,
      assetId,
      versionNo,
      status: "draft",
      r2Key,
      sha256: upload.sha256,
      originalName: upload.fileName,
      mime: upload.mime,
      sizeBytes: upload.sizeBytes,
      pageCount: upload.pageCount,
      preparedBy: actor.userId,
      market: campaign.market,
      channel: previous?.channel ?? null,
      intent: previous?.intent ?? null,
      caption: previous?.caption ?? null,
      landingUrl: previous?.landingUrl ?? null,
      createdAt: now.toISOString(),
      statusChangedAt: now.toISOString(),
    }).returning();
    if (!version) throw new ApiFailure("INTERNAL");
    await tx.update(schema.asset).set({ versionCounter: versionNo }).where(eq(schema.asset.id, assetId));
    const audit = { user: actor, roles, requestId, campaignId: campaign.id, assetId, versionId };
    await recordAssetEvent(tx, audit, "VERSION_UPLOADED", {
      fileSha256: version.sha256,
      detail: { fileName: version.originalName, sizeBytes: version.sizeBytes, pageCount: version.pageCount },
    });
    if (previous?.status === "approved") {
      await recordAssetEvent(tx, { ...audit, versionId: previous.id }, "APPROVAL_SUPERSEDED", {
        detail: { supersededBy: versionId },
      });
      await notifySuperseded(tx, actor, {
        campaignId: campaign.id,
        assetId,
        versionId: previous.id,
        displayId: asset.displayId,
        previous: previous.versionNo,
        current: versionNo,
      });
    }
    return publicVersion(version, asset);
  }).catch(async (error) => {
    const key = uploadedKey;
    if (key) {
      await db.transaction(async (tx) => {
        // Wait for the upload transaction to release its lock before deciding whether its object is referenced.
        await tx.select({ id: schema.asset.id }).from(schema.asset).where(eq(schema.asset.id, assetId)).for("update");
        const [reference] = await tx.select({ id: schema.assetVersion.id }).from(schema.assetVersion)
          .where(and(eq(schema.assetVersion.assetId, assetId), eq(schema.assetVersion.r2Key, key))).limit(1);
        if (!reference) await bucket.delete(key);
      }).catch(() => undefined);
    }
    if (violatesInFlightIndex(error)) throw new ApiFailure("VERSION_IN_FLIGHT");
    throw error;
  });
}

export function discardDraft(db: Db, actor: Session, versionId: string, reason: string | undefined, now: Date, requestId: string) {
  return db.transaction(async (tx) => {
    const { asset, campaign, roles, version } = await readVersion(tx, actor, versionId, true);
    const blocked = discardBlock(version.preparedBy, actor.userId, roles, version.status);
    if (blocked) throw new ApiFailure(blocked);
    const [discarded] = await tx.update(schema.assetVersion)
      .set({ status: "discarded", statusChangedAt: now.toISOString() })
      .where(eq(schema.assetVersion.id, versionId)).returning();
    if (!discarded) throw new ApiFailure("INTERNAL");
    await recordAssetEvent(tx, { user: actor, roles, campaignId: campaign.id, assetId: asset.id, versionId, requestId },
      "VERSION_DISCARDED", { reason: reason?.trim() || null });
    return publicVersion(discarded, asset);
  });
}
