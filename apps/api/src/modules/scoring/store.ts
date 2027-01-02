// Owner: M2 (Ownership.md); first written by the Leader at integration so Submit scores against the real
// database. The ScoringStore of @bcai/llm over Postgres and R2 (Architecture.md §7: the rows are the job state).
// Each state change writes its history row in the same transaction (FR-HIST-01).
import { and, asc, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { schema, uuidv7, type Db } from "@bcai/db";
import type { Channel, CheckType, Measurement, RunErrorCode, VersionStatus } from "@bcai/contracts";
import { claimsKeyOf, GEMINI_BASE_URL, safeRunErrorMessage, type LlmProvider, type NewFinding, type NewResult, type ProviderFileRow, type RunRow, type ScoringStore, type StoredResult } from "@bcai/llm";
import { recordEvent, type AuditActor, type DbTx } from "../history/record.js";
import { normalizeStoredRegion } from "../assets/data.js";
import { notifyInTx } from "../notifications/worker.js";
import { DISPLAY_WIDTH, measurementsKeyOf } from "../../../../../packages/domain/src/scoring/measured.js";
import { MAX_RUN_ATTEMPTS } from "../../../../../packages/domain/src/scoring/recovery.js";

const { allowedMark, asset, assetVersion, auditEvent, checkResult, checkRun, claim, finding, packRule, providerFile, rule, rulePack } = schema;

/** The R2 calls the store makes. */
export interface ScoringBucket {
  get(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>;
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
}

export interface ScoringStoreContext {
  db: Db;
  bucket: ScoringBucket;
  /** Who the history rows name: SYSTEM_ACTOR for the queue and the sweep, the person for Retry. */
  actor: AuditActor;
  requestId: string;
  provider?: LlmProvider;
  now?: () => Date;
}

const toDate = (v: string | null) => (v === null ? null : new Date(v));
const iso = (d: Date) => d.toISOString();

/** Data.md §3.4 keeps only `file_ref`; the URI and type are derived (Gemini: `files/<id>`, from the version). */
function fileUri(provider: string, ref: string) {
  return provider === "gemini" ? `${GEMINI_BASE_URL}/v1beta/${ref}` : ref;
}

function toRun(r: typeof checkRun.$inferSelect): RunRow {
  return {
    id: r.id, versionId: r.versionId, checkType: r.checkType, round: r.round, status: r.status, attempts: r.attempts,
    leaseUntil: toDate(r.leaseUntil), errorCode: r.errorCode, createdAt: new Date(r.createdAt), settledAt: toDate(r.settledAt),
  };
}

export function createPgScoringStore(ctx: ScoringStoreContext): ScoringStore & { cleanupMarkFiles(): Promise<void> } {
  const { db, bucket } = ctx;
  const uploadedMarkRefs: string[] = [];

  async function ids(tx: DbTx | Db, versionId: string) {
    const [row] = await tx.select({ campaignId: asset.campaignId, assetId: asset.id, fileSha256: assetVersion.sha256 }).from(assetVersion)
      .innerJoin(asset, eq(asset.id, assetVersion.assetId)).where(eq(assetVersion.id, versionId));
    return row!;
  }
  async function record(tx: DbTx, versionId: string, action: string, extra: { runId?: string; packRef?: string | null; detail?: Record<string, unknown>; reason?: string } = {}) {
    await recordEvent(tx, { actor: ctx.actor, requestId: ctx.requestId }, { action, versionId, ...(await ids(tx, versionId)), ...extra });
  }
  async function mimeOf(versionId: string) {
    const [v] = await db.select({ mime: assetVersion.mime }).from(assetVersion).where(eq(assetVersion.id, versionId));
    return v?.mime ?? "application/pdf";
  }

  /** What the Maker's browser measured, kept on the insert-only Submit row (ADR-071). */
  async function measurementsOf(versionId: string, channel: Channel | null): Promise<Measurement[]> {
    if (!channel || !DISPLAY_WIDTH[channel]) return [];
    const [row] = await db.select({ detail: auditEvent.detail }).from(auditEvent)
      .where(and(eq(auditEvent.versionId, versionId), eq(auditEvent.action, "VERSION_SUBMITTED"), eq(auditEvent.outcome, "ok")))
      .orderBy(desc(auditEvent.at)).limit(1);
    return (row?.detail as { measurements?: Measurement[] } | null)?.measurements ?? [];
  }

  const providerFiles: ScoringStore["providerFiles"] = {
    async get(versionId, provider) {
      const [row] = await db.select().from(providerFile).where(and(eq(providerFile.versionId, versionId), eq(providerFile.provider, provider)));
      if (!row) return null;
      return {
        versionId, provider, fileRef: row.fileRef, fileUri: fileUri(provider, row.fileRef), mimeType: await mimeOf(versionId),
        uploadedAt: new Date(row.uploadedAt), expiresAt: toDate(row.expiresAt), deletedAt: toDate(row.deletedAt),
      };
    },
    async insert(row: ProviderFileRow) {
      await db.insert(providerFile).values({
        versionId: row.versionId, provider: row.provider, fileRef: row.fileRef, uploadedAt: iso(row.uploadedAt),
        expiresAt: row.expiresAt ? iso(row.expiresAt) : null,
      }).onConflictDoNothing();
      return (await providerFiles.get(row.versionId, row.provider))!;
    },
    async replace(row: ProviderFileRow) {
      await db.insert(providerFile).values({
        versionId: row.versionId, provider: row.provider, fileRef: row.fileRef, uploadedAt: iso(row.uploadedAt),
        expiresAt: row.expiresAt ? iso(row.expiresAt) : null, deletedAt: row.deletedAt ? iso(row.deletedAt) : null,
      }).onConflictDoUpdate({
        target: [providerFile.versionId, providerFile.provider],
        set: { fileRef: row.fileRef, uploadedAt: iso(row.uploadedAt), expiresAt: row.expiresAt ? iso(row.expiresAt) : null, deletedAt: null },
      });
      return (await providerFiles.get(row.versionId, row.provider))!;
    },
    async markDeleted(versionId, provider, at) {
      await db.update(providerFile).set({ deletedAt: iso(at) })
        .where(and(eq(providerFile.versionId, versionId), eq(providerFile.provider, provider)));
    },
  };

  async function latestRuns(versionId: string) {
    const rows = await db.selectDistinctOn([checkRun.checkType]).from(checkRun)
      .where(eq(checkRun.versionId, versionId)).orderBy(checkRun.checkType, desc(checkRun.round));
    return rows;
  }

  return {
    providerFiles,

    async getVersion(versionId) {
      const [row] = await db.select({ v: assetVersion, campaignId: asset.campaignId })
        .from(assetVersion).innerJoin(asset, eq(asset.id, assetVersion.assetId))
        .where(eq(assetVersion.id, versionId));
      const v = row?.v;
      if (!v || !v.channel || !v.intent) return null;
      const runs = await latestRuns(versionId);
      const packId = runs.find((r) => r.packId)?.packId ?? null;
      const [pack] = packId ? await db.select({ code: rulePack.code, version: rulePack.version }).from(rulePack).where(eq(rulePack.id, packId)) : [];
      const packRules = packId
        ? await db.select({
          id: rule.id, code: rule.code, checkType: rule.checkType, status: rule.status, appliesTo: rule.appliesTo, channels: rule.channels,
          intents: rule.intents, severity: rule.severity, needsManual: rule.needsManual, standardText: rule.standardText, title: rule.title, howToCheck: rule.howToCheck,
        }).from(packRule).innerJoin(rule, eq(rule.id, packRule.ruleId)).where(and(eq(packRule.packId, packId), eq(rule.status, "approved")))
        : [];
      const claims = await db.select().from(claim).where(eq(claim.versionId, versionId)).orderBy(asc(claim.createdAt));
      return {
        id: v.id, campaignId: row.campaignId, status: v.status, channel: v.channel, intent: v.intent, caption: v.caption, sha256: v.sha256, pageCount: v.pageCount,
        measurements: await measurementsOf(versionId, v.channel),
        claims: claims.map((c) => ({ text: c.text, hasSource: Boolean(c.sourceRef?.trim() || c.sourceR2Key), limits: c.limits, validUntil: c.validUntil, location: c.location })),
        packRules: packRules.map((r) => ({ ...r, channels: r.channels as never, intents: r.intents as never })),
        statusChangedAt: new Date(v.statusChangedAt),
        packKey: pack ? `${pack.code}@${pack.version}` : "",
      };
    },

    async listRuns(versionId) {
      return (await latestRuns(versionId)).map(toRun);
    },

    async takeLease(runId, now, leaseMs) {
      const [row] = await db.update(checkRun)
        .set({ status: "running", leaseUntil: iso(new Date(now.getTime() + leaseMs)), attempts: sql`${checkRun.attempts} + 1` })
        .where(and(
          eq(checkRun.id, runId),
          lt(checkRun.attempts, MAX_RUN_ATTEMPTS),
          or(eq(checkRun.status, "pending"), and(eq(checkRun.status, "running"), or(isNull(checkRun.leaseUntil), lt(checkRun.leaseUntil, iso(now))))),
        ))
        .returning();
      return row ? toRun(row) : null;
    },

    async completeRun(result: NewResult, findings: NewFinding[], now: Date) {
      await db.transaction(async (tx) => {
        const [run] = await tx.select({ status: checkRun.status, packId: checkRun.packId }).from(checkRun).where(eq(checkRun.id, result.runId)).for("update");
        if (!run || run.status !== "running") return;
        const resultId = uuidv7();
        const inserted = await tx.insert(checkResult).values({
          id: resultId, runId: result.runId, versionId: result.versionId, checkType: result.checkType, modelScore: result.modelScore,
          finalScore: result.finalScore, band: result.band, gatesApplied: result.gatesApplied, reason: result.reason, uncertainty: result.uncertainty,
          modelId: result.modelId, promptVersion: result.promptVersion, schemaVersion: result.schemaVersion, rawRef: result.rawRef,
          reused: result.reused, reusedFromResultId: result.reusedFromResultId, marksReliedOn: result.marksReliedOn,
          // The database's clock, as for decisions: an override counts only when it is later than the result it changes.
          createdAt: sql`clock_timestamp()`,
        }).onConflictDoNothing().returning({ id: checkResult.id });
        if (!inserted.length) return; // UNIQUE(run_id): a duplicate delivery is harmless
        if (findings.length) {
          await tx.insert(finding).values(findings.map((f) => ({
            resultId, kind: f.kind, ruleId: f.ruleId, quote: f.quote, quoteVerified: f.quoteVerified, evidence: f.evidence,
            page: f.page, region: f.region, severity: f.severity, confidence: f.confidence,
          })));
        }
        await tx.update(checkRun).set({ status: "succeeded", errorCode: null, leaseUntil: null, settledAt: iso(now) }).where(eq(checkRun.id, result.runId));
        const [pack] = run.packId ? await tx.select({ code: rulePack.code, version: rulePack.version }).from(rulePack).where(eq(rulePack.id, run.packId)) : [];
        await record(tx, result.versionId, result.reused ? "RUN_REUSED" : "RUN_SUCCEEDED", {
          runId: result.runId,
          packRef: pack ? `${pack.code}@${pack.version}` : null,
          detail: { checkType: result.checkType, band: result.band, finalScore: result.finalScore, modelId: result.modelId, promptVersion: result.promptVersion },
        });
      });
    },

    async releaseRun(runId, code) {
      await db.update(checkRun).set({ status: "pending", errorCode: code, leaseUntil: null }).where(and(eq(checkRun.id, runId), eq(checkRun.status, "running")));
    },

    async failRun(runId: string, code: RunErrorCode, _message: string, now: Date) {
      await db.transaction(async (tx) => {
        const [row] = await tx.update(checkRun)
          .set({ status: "failed", errorCode: code, errorMessage: safeRunErrorMessage(code), leaseUntil: null, settledAt: iso(now) })
          .where(and(eq(checkRun.id, runId), ne(checkRun.status, "succeeded"), ne(checkRun.status, "na"), ne(checkRun.status, "failed")))
          .returning();
        if (row) await record(tx, row.versionId, "RUN_FAILED", { runId, detail: { checkType: row.checkType, code } });
      });
    },

    async settleVersion(versionId, to, now) {
      return db.transaction(async (tx) => {
        const [row] = await tx.update(assetVersion).set({ status: to, statusChangedAt: iso(now) })
          .where(and(eq(assetVersion.id, versionId), eq(assetVersion.status, "scoring")))
          .returning({ id: assetVersion.id, assetId: assetVersion.assetId, versionNo: assetVersion.versionNo });
        if (!row) return false;
        const [a] = await tx.select({ displayId: asset.displayId }).from(asset).where(eq(asset.id, row.assetId));
        const ref = `${a?.displayId ?? "Asset"} v${row.versionNo}`;
        await record(tx, versionId, to === "in_review" ? "VERSION_SCORED" : "VERSION_SCORING_FAILED");
        await notifyInTx(tx, "https://app.local", to === "in_review"
          ? { eventId: `scored:${versionId}:${now.getTime()}`, kind: "version_scored", versionId, actorId: null, title: "Scoring complete", message: `${ref} finished scoring and is ready for review.` }
          : { eventId: `score-fail:${versionId}:${now.getTime()}`, kind: "scoring_failed", versionId, actorId: null, title: "Scoring failed", message: `${ref} could not finish scoring.` });
        return true;
      });
    },

    async saveRaw(runId, text) {
      const key = `raw/${runId}.json`;
      await bucket.put(key, text, { httpMetadata: { contentType: "application/json" } });
      return key;
    },

    async openObject(versionId) {
      const [v] = await db.select({ r2Key: assetVersion.r2Key, mime: assetVersion.mime, size: assetVersion.sizeBytes, sha256: assetVersion.sha256 })
        .from(assetVersion).where(eq(assetVersion.id, versionId));
      if (!v) throw new Error("Version not found");
      const object = await bucket.get(v.r2Key);
      if (!object) throw new Error("Version file is missing in storage");
      return { body: object.body, sizeBytes: object.size ?? v.size, mimeType: v.mime, sha256: v.sha256 };
    },

    async allowedMarks(versionId) {
      if (!ctx.provider) return [];
      const [row] = await db.select({ campaignId: asset.campaignId, channel: assetVersion.channel })
        .from(assetVersion).innerJoin(asset, eq(asset.id, assetVersion.assetId))
        .where(eq(assetVersion.id, versionId));
      if (!row?.channel) return [];
      const nowIso = (ctx.now?.() ?? new Date()).toISOString();
      const marks = await db.select().from(allowedMark)
        .where(and(
          eq(allowedMark.campaignId, row.campaignId),
          sql`${row.channel} = ANY(${allowedMark.channels})`,
          sql`${allowedMark.validFrom} <= ${nowIso}`,
          sql`${allowedMark.validUntil} > ${nowIso}`,
        ));
      const out: { id: string; label: string; fileUri: string; mimeType: string }[] = [];
      for (const mark of marks) {
        const obj = await bucket.get(mark.r2Key);
        if (!obj) continue;
        const uploaded = await ctx.provider.uploadFile({
          body: obj.body,
          sizeBytes: obj.size,
          mimeType: mark.mime,
          displayName: mark.id,
        });
        uploadedMarkRefs.push(uploaded.ref);
        out.push({ id: mark.id, label: mark.label, fileUri: uploaded.uri, mimeType: uploaded.mimeType });
      }
      return out;
    },

    async cleanupMarkFiles() {
      const refs = uploadedMarkRefs.splice(0, uploadedMarkRefs.length);
      if (!refs.length || !ctx.provider) return;
      await Promise.allSettled(refs.map((ref) => ctx.provider!.deleteFile(ref)));
    },

    async findScoringVersions() {
      const rows = await db.select({ versionId: assetVersion.id, since: assetVersion.statusChangedAt })
        .from(assetVersion).where(eq(assetVersion.status, "scoring"));
      return rows.map((r) => ({ versionId: r.versionId, since: new Date(r.since) }));
    },

    async isLatestVersion(versionId) {
      const [v] = await db.select({ assetId: assetVersion.assetId }).from(assetVersion).where(eq(assetVersion.id, versionId));
      if (!v) return false;
      const [latest] = await db.select({ id: assetVersion.id }).from(assetVersion)
        .where(and(eq(assetVersion.assetId, v.assetId), ne(assetVersion.status, "discarded")))
        .orderBy(desc(assetVersion.versionNo)).limit(1);
      return latest?.id === versionId;
    },

    async startRetryRound(versionId, checks: readonly CheckType[], round, now) {
      return db.transaction(async (tx) => {
        const [row] = await tx.update(assetVersion).set({ status: "scoring" as VersionStatus, statusChangedAt: iso(now) })
          .where(and(eq(assetVersion.id, versionId), eq(assetVersion.status, "scoring_failed"))).returning({ id: assetVersion.id });
        if (!row) return false;
        const previous = await tx.selectDistinctOn([checkRun.checkType], { checkType: checkRun.checkType, packId: checkRun.packId })
          .from(checkRun).where(and(eq(checkRun.versionId, versionId), inArray(checkRun.checkType, [...checks])))
          .orderBy(checkRun.checkType, desc(checkRun.round));
        await tx.insert(checkRun).values(checks.map((checkType) => ({
          versionId, checkType, round, status: "pending" as const, createdAt: iso(now),
          packId: previous.find((p) => p.checkType === checkType)?.packId ?? null,
        })));
        await record(tx, versionId, "SCORING_RETRIED", { detail: { checks: [...checks], round } });
        return true;
      });
    },

    async findReusable(key) {
      const candidates = await db.select({ result: checkResult, campaignId: asset.campaignId, channel: assetVersion.channel }).from(checkResult)
        .innerJoin(assetVersion, eq(assetVersion.id, checkResult.versionId))
        .innerJoin(asset, eq(asset.id, assetVersion.assetId))
        .innerJoin(checkRun, eq(checkRun.id, checkResult.runId))
        .innerJoin(rulePack, eq(rulePack.id, checkRun.packId))
        .where(and(
          eq(checkResult.reused, false),
          eq(assetVersion.sha256, key.sha256),
          eq(checkResult.checkType, key.checkType),
          eq(checkResult.promptVersion, key.promptVersion),
          eq(checkResult.modelId, key.modelId),
          sql`${rulePack.code} || '@' || ${rulePack.version} = ${key.packKey}`,
          key.campaignId ? eq(asset.campaignId, key.campaignId) : undefined,
          key.channel ? eq(assetVersion.channel, key.channel) : undefined,
          key.intent ? eq(assetVersion.intent, key.intent) : undefined,
          key.caption !== undefined ? sql`coalesce(${assetVersion.caption}, '') = ${key.caption ?? ""}` : undefined,
        ))
        .orderBy(asc(checkResult.createdAt)).limit(5);
      let hit: (typeof candidates)[number] | undefined;
      for (const candidate of candidates) {
        if (key.claimsKey !== undefined) {
          const hitClaims = await db.select().from(claim).where(eq(claim.versionId, candidate.result.versionId)).orderBy(asc(claim.createdAt));
          const mapped = hitClaims.map((c) => ({ text: c.text, hasSource: Boolean(c.sourceRef?.trim() || c.sourceR2Key), limits: c.limits, validUntil: c.validUntil, location: c.location }));
          if (claimsKeyOf(mapped) !== key.claimsKey) continue;
        }
        if (key.measurementsKey !== undefined && measurementsKeyOf(await measurementsOf(candidate.result.versionId, candidate.channel)) !== key.measurementsKey) continue;
        if (key.checkType === "logo" && candidate.channel) {
          const marks = await db.select({ createdAt: allowedMark.createdAt, validFrom: allowedMark.validFrom, validUntil: allowedMark.validUntil })
            .from(allowedMark)
            .where(and(eq(allowedMark.campaignId, candidate.campaignId), sql`${candidate.channel} = ANY(${allowedMark.channels})`));
          const scoredAt = Date.parse(candidate.result.createdAt);
          const nowMs = Date.now();
          const changed = marks.some((m) =>
            Date.parse(m.createdAt) > scoredAt
            || (Date.parse(m.validFrom) <= scoredAt && Date.parse(m.validUntil) > scoredAt) !== (Date.parse(m.validFrom) <= nowMs && Date.parse(m.validUntil) > nowMs));
          if (changed) continue;
        }
        hit = candidate;
        break;
      }
      if (!hit) return null;
      const r = hit.result;
      const rows = await db.select({ f: finding, code: rule.code }).from(finding).leftJoin(rule, eq(rule.id, finding.ruleId)).where(eq(finding.resultId, r.id));
      const stored: StoredResult = {
        id: r.id, createdAt: new Date(r.createdAt), runId: r.runId, versionId: r.versionId, checkType: r.checkType, modelScore: r.modelScore,
        finalScore: r.finalScore, band: r.band, gatesApplied: r.gatesApplied as never, reason: r.reason, scopeNote: null, uncertainty: r.uncertainty,
        modelId: r.modelId, promptVersion: r.promptVersion, schemaVersion: r.schemaVersion, rawRef: r.rawRef, reused: r.reused,
        reusedFromResultId: r.reusedFromResultId, marksReliedOn: r.marksReliedOn,
        findings: rows.map(({ f, code }) => ({
          kind: f.kind, ruleId: f.ruleId, ruleCode: code ?? null, quote: f.quote, quoteVerified: f.quoteVerified, evidence: f.evidence ?? "",
          page: f.page ?? 1, region: normalizeStoredRegion(f.region, f.page), severity: f.severity ?? "minor", confidence: f.confidence ?? 1,
        })),
      };
      return stored;
    },
  };
}
