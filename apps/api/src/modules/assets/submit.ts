import { IdempotencyKeySchema, type Measurement } from "@bcai/contracts";
import { schema, type Db } from "@bcai/db";
import { and, eq, or, isNull, lte, gt, sql } from "drizzle-orm";
import { initialCheckRuns } from "../../../../../packages/domain/src/assets/submit-plan.js";
import { DISPLAY_WIDTH, isMeasuredRule } from "../../../../../packages/domain/src/scoring/measured.js";
import type { Bindings, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { latestVersion, publicVersion, readVersion } from "./data.js";
import { recordAssetEvent } from "./mutations.js";

type ScoringMessage = { kind: "score" | "watchdog"; versionId: string };
interface ScoringQueue {
  send(message: ScoringMessage, options?: { delaySeconds?: number }): Promise<void>;
}

const WATCHDOG_SECONDS = 10 * 60;
const queueIn = (bindings: Bindings & { WORK?: ScoringQueue }) => bindings?.WORK;

export async function enqueueScoring(bindings: Bindings, versionId: string) {
  const queue = queueIn(bindings);
  // The queue binding and consumer are supplied by M2/Leader. The stored runs are the recovery source.
  if (!queue) return;
  await Promise.all([
    queue.send({ kind: "score", versionId }),
    queue.send({ kind: "watchdog", versionId }, { delaySeconds: WATCHDOG_SECONDS }),
  ]);
}

async function submitKey(header: string | undefined, actor: Session, versionId: string) {
  const value = IdempotencyKeySchema.safeParse(header);
  if (!value.success) throw new ApiFailure("VALIDATION_FAILED", "A valid Idempotency-Key is required.");
  const bytes = new TextEncoder().encode(JSON.stringify(["submit-version", actor.userId, versionId, value.data]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function submitVersion(
  db: Db, actor: Session, versionId: string, header: string | undefined, now: Date, requestId: string, measurements: readonly Measurement[] = [],
) {
  const keyHash = await submitKey(header, actor, versionId);
  return db.transaction(async (tx) => {
    const { version, asset, campaign, roles } = await readVersion(tx, actor, versionId, true);
    if (version.preparedBy !== actor.userId || !roles.includes("maker")) throw new ApiFailure("FORBIDDEN");

    if (version.submittedAt) {
      const [prior] = await tx.select({ detail: schema.auditEvent.detail }).from(schema.auditEvent).where(and(
        eq(schema.auditEvent.versionId, versionId),
        eq(schema.auditEvent.actorId, actor.userId),
        eq(schema.auditEvent.action, "VERSION_SUBMITTED"),
        sql`${schema.auditEvent.detail}->>'submitKeyHash' = ${keyHash}`,
      )).limit(1);
      if (prior) {
        const escalated = !!(prior.detail && typeof prior.detail === "object" && "escalated" in prior.detail && prior.detail.escalated === true);
        const result = publicVersion({ ...version, escalated, status: "scoring", statusChangedAt: version.submittedAt }, asset);
        // Re-send when still scoring, including recovery after a previously failed enqueue.
        return { result, enqueue: version.status === "scoring" };
      }
    }

    if (version.status !== "draft" || (await latestVersion(tx, asset.id))?.id !== versionId) throw new ApiFailure("INVALID_TRANSITION");
    if (campaign.status !== "active" || Date.parse(campaign.endsAt) <= now.getTime()) throw new ApiFailure("CAMPAIGN_INACTIVE");
    if (!version.channel || !version.intent) throw new ApiFailure("VALIDATION_FAILED", "Set a channel and an intent before submitting.");

    const timestamp = now.toISOString();
    const [mapping] = await tx.select({ packId: schema.campaignPack.packId }).from(schema.campaignPack)
      .innerJoin(schema.rulePack, eq(schema.rulePack.id, schema.campaignPack.packId))
      .where(and(
        eq(schema.campaignPack.campaignId, campaign.id),
        eq(schema.campaignPack.channel, version.channel),
        eq(schema.rulePack.status, "published"),
        lte(schema.rulePack.validFrom, timestamp),
        or(isNull(schema.rulePack.validUntil), gt(schema.rulePack.validUntil, timestamp)),
      )).for("share", { of: [schema.campaignPack, schema.rulePack] });
    if (!mapping) throw new ApiFailure("NO_PACK_FOR_CHANNEL");

    const rules = await tx.select({ checkType: schema.rule.checkType, channels: schema.rule.channels, intents: schema.rule.intents })
      .from(schema.packRule)
      .innerJoin(schema.rule, eq(schema.rule.id, schema.packRule.ruleId))
      .where(and(eq(schema.packRule.packId, mapping.packId), eq(schema.rule.appliesTo, "asset"), eq(schema.rule.status, "approved")));
    const claims = await tx.select({ id: schema.claim.id }).from(schema.claim).where(eq(schema.claim.versionId, versionId)).limit(1);
    const runs = initialCheckRuns(version.channel, version.intent, rules, claims.length);

    const [updated] = await tx.update(schema.assetVersion)
      .set({ status: "scoring", submittedAt: timestamp, statusChangedAt: timestamp })
      .where(eq(schema.assetVersion.id, versionId)).returning();
    if (!updated) throw new ApiFailure("INTERNAL");
    await tx.insert(schema.checkRun).values(runs.map((run) => ({
      ...run, versionId, packId: mapping.packId, createdAt: timestamp, settledAt: run.status === "na" ? timestamp : null,
    })));
    // The history row keeps what the browser measured: insert-only, and read by the scoring job (ADR-071).
    const measured = DISPLAY_WIDTH[version.channel] ? measurements.filter((m) => isMeasuredRule(m.rule) && m.page <= version.pageCount) : [];
    await recordAssetEvent(tx, { user: actor, roles, campaignId: campaign.id, assetId: asset.id, versionId, requestId },
      "VERSION_SUBMITTED", { detail: { packId: mapping.packId, submitKeyHash: keyHash, escalated: updated.escalated, ...(measured.length ? { measurements: measured } : {}) } });
    return { result: publicVersion(updated, asset), enqueue: true };
  });
}
