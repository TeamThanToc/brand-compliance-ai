import { schema, type Db } from "@bcai/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Bindings } from "../../env.js";
import {
  guidelineBucket, guidelineDto, insertGuidelineDrafts, withRulesDb, type GuidelineBucket,
} from "./guidelines.js";
import { extractGuidelineRange, GUIDELINE_PAGE_RANGE, readStoredDrafts, type GuidelinePdf } from "./model-extractor.js";

const WorkSchema = z.object({ kind: z.literal("rule-extract"), guidelineId: z.uuid() });
const FileSchema = z.object({ ref: z.string().min(1), uri: z.url(), expiresAt: z.iso.datetime().nullable() });
const INCOMPLETE = ["pending", "extracting"] as const;
const JSON_METADATA = { httpMetadata: { contentType: "application/json" } };
type Work = z.infer<typeof WorkSchema>;
type StoredFile = z.infer<typeof FileSchema>;

interface RuleQueueEnv extends Bindings {
  WORK?: { send(body: Work, options?: { delaySeconds?: number }): Promise<void> };
}

export interface GuidelineQueueModel {
  uploadFile(pdf: GuidelinePdf): Promise<{ ref: string; uri: string; expiresAt: Date | null }>;
  deleteFile(ref: string, options?: { signal?: AbortSignal }): Promise<void>;
  generate: Parameters<typeof extractGuidelineRange>[0];
}

export function readGuidelineWork(body: unknown): Work | undefined {
  const parsed = WorkSchema.safeParse(body);
  return parsed.success ? parsed.data : undefined;
}

export function guidelineRetry(error: unknown, attempts: number) {
  if (attempts >= 3) return null;
  if (error && typeof error === "object" && "transient" in error && error.transient === false) return null;
  const hint = error && typeof error === "object" && "retryAfterMs" in error && typeof error.retryAfterMs === "number"
    ? Math.ceil(error.retryAfterMs / 1000) : 0;
  return Math.min(3600, Math.max(attempts <= 1 ? 10 : 40, hint));
}

export async function enqueueGuideline(env: RuleQueueEnv, guidelineId: string) {
  if (!env.WORK) return false;
  await env.WORK.send({ kind: "rule-extract", guidelineId });
  return true;
}

function jobKeys(source: string) {
  const prefix = source + ".extraction/";
  return {
    file: prefix + "provider.json",
    next: prefix + "next-page.json",
    range: (start: number) => prefix + String(start) + ".json",
  };
}

async function readJson(bucket: GuidelineBucket, key: string) {
  const object = await bucket.get(key);
  return object ? await object.json() : null;
}

async function writeJson(bucket: GuidelineBucket, key: string, body: unknown) {
  if (!(await bucket.put(key, JSON.stringify(body), JSON_METADATA))) throw new Error("Could not store extraction progress");
}

async function getProviderFile(bucket: GuidelineBucket, fileKey: string, source: string, model: GuidelineQueueModel): Promise<StoredFile> {
  const previous = FileSchema.safeParse(await readJson(bucket, fileKey));
  if (previous.success && (!previous.data.expiresAt || Date.parse(previous.data.expiresAt) > Date.now() + 120000)) {
    return previous.data;
  }
  const pdf = await bucket.get(source);
  if (!pdf?.body || !pdf.size) throw new Error("Guideline PDF could not be read");
  const file = await model.uploadFile({ body: pdf.body, sizeBytes: pdf.size, mimeType: "application/pdf" });
  const stored = FileSchema.parse({ ref: file.ref, uri: file.uri, expiresAt: file.expiresAt?.toISOString() ?? null });
  await writeJson(bucket, fileKey, stored);
  return stored;
}

async function advanceExtraction(db: Db, bucket: GuidelineBucket, job: Work, createModel: () => GuidelineQueueModel) {
  return db.transaction(async (tx) => {
    // One transaction locks this guideline for one page range. Retries reuse the private R2 checkpoints.
    const [row] = await tx.select().from(schema.guideline)
      .where(eq(schema.guideline.id, job.guidelineId)).for("update", { skipLocked: true });
    if (!row) {
      const [exists] = await tx.select({ id: schema.guideline.id }).from(schema.guideline)
        .where(eq(schema.guideline.id, job.guidelineId));
      return { kind: exists ? "busy" : "done" } as const;
    }
    if (row.ingestionStatus !== "pending" && row.ingestionStatus !== "extracting") return { kind: "done" } as const;

    const keys = jobKeys(row.r2Key);
    const next = z.number().int().positive().nullable().parse(await readJson(bucket, keys.next)) ?? 1;
    if (next <= row.pageCount) {
      const key = keys.range(next);
      if (!(await readJson(bucket, key))) {
        const model = createModel();
        const file = await getProviderFile(bucket, keys.file, row.r2Key, model);
        const end = Math.min(row.pageCount, next + GUIDELINE_PAGE_RANGE - 1);
        const drafts = await extractGuidelineRange((input) => model.generate(input), file.uri, next, end);
        await writeJson(bucket, key, { rules: drafts });
      }

      const advance = next + GUIDELINE_PAGE_RANGE;
      await writeJson(bucket, keys.next, advance);
      if (advance <= row.pageCount) {
        if (row.ingestionStatus === "pending") {
          await tx.update(schema.guideline).set({ ingestionStatus: "extracting" }).where(eq(schema.guideline.id, job.guidelineId));
        }
        return { kind: "next" } as const;
      }
    }

    const discardKeys = [keys.next, keys.file];
    let count = 0;
    for (let start = 1; start <= row.pageCount; start += GUIDELINE_PAGE_RANGE) {
      const key = keys.range(start);
      const drafts = readStoredDrafts(await readJson(bucket, key));
      await insertGuidelineDrafts(tx, guidelineDto(row), drafts);
      count += drafts.length;
      discardKeys.push(key);
    }
    const file = FileSchema.safeParse(await readJson(bucket, keys.file));
    await tx.update(schema.guideline).set({ ingestionStatus: count > 0 ? "in_review" : "failed" })
      .where(eq(schema.guideline.id, job.guidelineId));
    return { kind: "finished", discardKeys, fileRef: file.success ? file.data.ref : null } as const;
  });
}

export async function runGuidelineWork(
  db: Db, env: RuleQueueEnv, job: Work, attempts: number, makeModel: (db: Db) => GuidelineQueueModel,
): Promise<{ ack: true } | { ack: false; retryDelaySeconds: number }> {
  try {
    const bucket = guidelineBucket(env);
    const result = await advanceExtraction(db, bucket, job, () => makeModel(db));
    if (result.kind === "busy") return { ack: false, retryDelaySeconds: 5 };
    if (result.kind === "next" && !(await enqueueGuideline(env, job.guidelineId).catch(() => false))) {
      return { ack: false, retryDelaySeconds: 10 };
    }
    if (result.kind === "finished") {
      const cleanup = result.discardKeys.map((key) => bucket.delete(key));
      if (result.fileRef) {
        const fileRef = result.fileRef;
        cleanup.push(Promise.resolve().then(() => makeModel(db).deleteFile(fileRef, { signal: AbortSignal.timeout(5000) })));
      }
      await Promise.allSettled(cleanup);
    }
    return { ack: true };
  } catch (error) {
    const delay = guidelineRetry(error, attempts);
    if (delay !== null) return { ack: false, retryDelaySeconds: delay };
    await db.update(schema.guideline).set({ ingestionStatus: "failed" })
      .where(and(eq(schema.guideline.id, job.guidelineId), inArray(schema.guideline.ingestionStatus, INCOMPLETE)));
    return { ack: true };
  }
}

export function consumeGuidelineWork(
  env: RuleQueueEnv, job: Work, attempts: number, makeModel: (db: Db) => GuidelineQueueModel,
) {
  return withRulesDb(env, (db) => runGuidelineWork(db, env, job, attempts, makeModel));
}

export function requeueGuidelineWork(env: RuleQueueEnv) {
  if (!env.WORK) return Promise.resolve();
  return withRulesDb(env, async (db) => {
    const rows = await db.select({ id: schema.guideline.id }).from(schema.guideline)
      .where(inArray(schema.guideline.ingestionStatus, INCOMPLETE)).orderBy(asc(schema.guideline.createdAt)).limit(50);
    await Promise.allSettled(rows.map(({ id }) => enqueueGuideline(env, id)));
  });
}
