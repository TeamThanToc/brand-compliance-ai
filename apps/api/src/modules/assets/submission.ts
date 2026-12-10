import { ClaimInputSchema, ClaimSchema, UPLOAD_LIMITS, type UpdateSubmissionRecordInputSchema } from "@bcai/contracts";
import { schema, uuidv7, type Db } from "@bcai/db";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { editableDraftBlock, normalizeClaimValue } from "../../../../../packages/domain/src/assets/submission.js";
import type { Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { iso, publicVersion, readVersion, type AssetQuery } from "./data.js";
import { recordAssetEvent, type AssetBucket } from "./mutations.js";
import { parseUploadHeaders, writeUpload } from "./upload.js";

type RecordInput = z.infer<typeof UpdateSubmissionRecordInputSchema>;
type ClaimInput = z.infer<typeof ClaimInputSchema>;
type ClaimRow = typeof schema.claim.$inferSelect;

async function editableDraft(tx: AssetQuery, user: Session, versionId: string, now: Date) {
  const context = await readVersion(tx, user, versionId, true);
  const blocked = editableDraftBlock(context.version.preparedBy, user.userId, context.roles, context.version.status);
  if (blocked) throw new ApiFailure(blocked);
  if (context.campaign.status !== "active" || Date.parse(context.campaign.endsAt) <= now.getTime()) {
    throw new ApiFailure("CAMPAIGN_INACTIVE");
  }
  return context;
}

function auditContext(context: Awaited<ReturnType<typeof editableDraft>>, user: Session, requestId: string) {
  return { user, requestId, roles: context.roles, campaignId: context.campaign.id, assetId: context.asset.id, versionId: context.version.id };
}

export function updateSubmission(db: Db, actor: Session, versionId: string, input: RecordInput, now: Date, requestId: string) {
  return db.transaction(async (tx) => {
    const context = await editableDraft(tx, actor, versionId, now);
    const update = {
      channel: input.channel,
      intent: input.intent,
      caption: input.caption === undefined ? context.version.caption : input.caption,
      landingUrl: input.landingUrl === undefined ? context.version.landingUrl : input.landingUrl,
    };
    const fields = (["channel", "intent", "caption", "landingUrl"] as const).filter((key) => context.version[key] !== update[key]);
    const [version] = await tx.update(schema.assetVersion).set(update).where(eq(schema.assetVersion.id, versionId)).returning();
    if (!version) throw new ApiFailure("NOT_FOUND");
    await recordAssetEvent(tx, auditContext(context, actor, requestId), "SUBMISSION_UPDATED", { detail: { changedFields: fields } });
    return publicVersion(version, context.asset);
  });
}

export async function readClaimForm(request: Request) {
  const length = request.headers.get("content-length");
  const size = length === null ? null : Number(length);
  if (size !== null && size > UPLOAD_LIMITS.evidenceBytes + 64 * 1024) throw new ApiFailure("FILE_TOO_LARGE");
  if (size !== null && (!Number.isSafeInteger(size) || size <= 0)) throw new ApiFailure("VALIDATION_FAILED");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiFailure("VALIDATION_FAILED");
  }
  const metadata = form.get("meta");
  let json: unknown;
  try {
    if (typeof metadata !== "string") throw new Error();
    json = JSON.parse(metadata);
  } catch {
    throw new ApiFailure("VALIDATION_FAILED");
  }
  const result = ClaimInputSchema.safeParse(json);
  if (!result.success) throw new ApiFailure("VALIDATION_FAILED");
  const file = form.get("file");
  if (file !== null && typeof file === "string") throw new ApiFailure("VALIDATION_FAILED");
  if (file && file.size > UPLOAD_LIMITS.evidenceBytes) throw new ApiFailure("FILE_TOO_LARGE");
  return { input: result.data, file };
}

async function saveEvidence(bucket: AssetBucket, key: string, file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const request = new Request("https://evidence.example.com/", {
    method: "POST",
    body: file,
    headers: {
      "content-type": file.type,
      "content-length": String(file.size),
      "x-file-name": encodeURIComponent(file.name),
      "x-file-sha256": sha256,
      "x-page-count": "1",
      "idempotency-key": key,
    },
  });
  await writeUpload(bucket, key, request, parseUploadHeaders(request));
}

function publicClaim(claim: ClaimRow) {
  return ClaimSchema.parse({ ...claim, validUntil: claim.validUntil && iso(claim.validUntil) });
}

function required(value: string) {
  const result = normalizeClaimValue(value);
  if (!result) throw new ApiFailure("VALIDATION_FAILED");
  return result;
}

export function addClaim(
  db: Db,
  bucket: AssetBucket | undefined,
  actor: Session,
  versionId: string,
  input: ClaimInput,
  file: File | null,
  now: Date,
  requestId: string,
) {
  return db.transaction(async (tx) => {
    const context = await editableDraft(tx, actor, versionId, now);
    const text = required(input.text);
    const sourceRef = required(input.sourceRef);
    const id = uuidv7();
    const sourceR2Key = file ? ["claims", versionId, crypto.randomUUID()].join("/") : null;
    if (file && sourceR2Key) {
      if (!bucket) throw new ApiFailure("INTERNAL");
      await saveEvidence(bucket, sourceR2Key, file);
    }
    try {
      const [claim] = await tx.insert(schema.claim).values({
        id, versionId, text, sourceRef, sourceR2Key, sourceFileName: file?.name ?? null,
        limits: input.limits ?? null, validUntil: input.validUntil ?? null, location: input.location ?? null,
      }).returning();
      if (!claim) throw new ApiFailure("INTERNAL");
      await recordAssetEvent(tx, auditContext(context, actor, requestId), "CLAIM_ADDED", { detail: { claimId: claim.id } });
      return publicClaim(claim);
    } catch (error) {
      if (sourceR2Key && bucket) await bucket.delete(sourceR2Key).catch(() => undefined);
      throw error;
    }
  });
}

export function updateClaim(db: Db, actor: Session, versionId: string, claimId: string, input: Partial<ClaimInput>, now: Date, requestId: string) {
  return db.transaction(async (tx) => {
    const context = await editableDraft(tx, actor, versionId, now);
    if (Object.keys(input).length === 0) throw new ApiFailure("VALIDATION_FAILED");
    const [claim] = await tx.update(schema.claim).set({
      ...input,
      text: input.text === undefined ? undefined : required(input.text),
      sourceRef: input.sourceRef === undefined ? undefined : required(input.sourceRef),
    }).where(and(eq(schema.claim.id, claimId), eq(schema.claim.versionId, versionId))).returning();
    if (!claim) throw new ApiFailure("NOT_FOUND");
    await recordAssetEvent(tx, auditContext(context, actor, requestId), "CLAIM_UPDATED", { detail: { claimId } });
    return publicClaim(claim);
  });
}

export function deleteClaim(db: Db, actor: Session, versionId: string, claimId: string, now: Date, requestId: string) {
  return db.transaction(async (tx) => {
    const context = await editableDraft(tx, actor, versionId, now);
    const [claim] = await tx.delete(schema.claim)
      .where(and(eq(schema.claim.id, claimId), eq(schema.claim.versionId, versionId))).returning({ id: schema.claim.id });
    if (!claim) throw new ApiFailure("NOT_FOUND");
    await recordAssetEvent(tx, auditContext(context, actor, requestId), "CLAIM_REMOVED", { detail: { claimId } });
  });
}
