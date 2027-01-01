import type { ModelDraft } from "./model-extractor.js";
import {
  GuidelineSchema, UPLOAD_LIMITS, UploadGuidelineMetaSchema, type Guideline,
} from "@bcai/contracts";
import { schema, uuidv7, type Db } from "@bcai/db";
import { asc, desc, eq } from "drizzle-orm";
import { parseNfBgPages } from "../../../../../packages/domain/src/rules/extraction.js";
import type { Bindings, Session } from "../../env.js";
import { requestDb } from "../../request-db.js";
import { ApiFailure } from "../../errors.js";

export interface GuidelineBucket {
  put(key: string, value: Blob | string, options: { sha256?: string; httpMetadata: { contentType: string } }): Promise<{ size: number } | null>;
  get(key: string): Promise<{ json(): Promise<unknown>; body?: ReadableStream<Uint8Array>; size?: number } | null>;
  delete(key: string): Promise<void>;
}

export type GuidelineExtractor = (pageTexts: readonly string[]) => Promise<readonly ModelDraft[]>;
type GuidelineRow = typeof schema.guideline.$inferSelect;

export async function withRulesDb<T>(env: Bindings, read: (db: Db) => Promise<T>) {
  if (!env?.DATABASE_URL) throw new ApiFailure("INTERNAL");
  const { db, close } = requestDb(env);
  try {
    return await read(db);
  } finally {
    await close();
  }
}

export function guidelineBucket(env: Bindings): GuidelineBucket {
  const bucket = env?.BUCKET;
  if (!bucket || !("put" in bucket) || !("get" in bucket) || !("delete" in bucket)) throw new ApiFailure("INTERNAL");
  if (typeof bucket.put !== "function" || typeof bucket.get !== "function" || typeof bucket.delete !== "function") {
    throw new ApiFailure("INTERNAL");
  }
  return bucket as GuidelineBucket;
}

export function guidelineDto(row: GuidelineRow): Guideline {
  return GuidelineSchema.parse({ ...row, fileName: row.originalName, createdAt: new Date(row.createdAt).toISOString() });
}

export async function listGuidelines(db: Db) {
  const rows = await db.select().from(schema.guideline).orderBy(desc(schema.guideline.createdAt), asc(schema.guideline.id));
  return rows.map(guidelineDto);
}

async function readUpload(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiFailure("VALIDATION_FAILED");
  }
  const file = form.get("file");
  if (!file || typeof file === "string" || file.type !== "application/pdf") throw new ApiFailure("FILE_TYPE");
  if (file.size > UPLOAD_LIMITS.guidelineBytes) throw new ApiFailure("FILE_TOO_LARGE");
  if (await file.slice(0, 5).text() !== "%PDF-") throw new ApiFailure("FILE_TYPE");
  const input = form.get("meta");
  let json: unknown;
  if (typeof input !== "string") throw new ApiFailure("VALIDATION_FAILED");
  try {
    json = JSON.parse(input);
  } catch {
    throw new ApiFailure("VALIDATION_FAILED");
  }
  if (json && typeof json === "object" && "pageCount" in json && Number(json.pageCount) > UPLOAD_LIMITS.guidelinePages) {
    throw new ApiFailure("TOO_MANY_PAGES");
  }
  const parsed = UploadGuidelineMetaSchema.safeParse(json);
  if (!parsed.success || parsed.data.pageCount !== parsed.data.pageTexts.length) throw new ApiFailure("VALIDATION_FAILED");
  return { file, meta: parsed.data };
}

export async function storeGuideline(db: Db, bucket: GuidelineBucket, actor: Session, request: Request, requestId: string) {
  const { file, meta } = await readUpload(request);
  const code = meta.code.trim().toUpperCase();
  const title = meta.title.trim();
  const versionLabel = meta.versionLabel.trim();
  if (!code || !title || !versionLabel) throw new ApiFailure("VALIDATION_FAILED");
  const id = uuidv7();
  const key = "guidelines/" + id + "/" + crypto.randomUUID();
  const textsKey = "guidelines/" + id + "/" + crypto.randomUUID();
  const written: string[] = [];
  let keepObjects = false;
  try {
    const object = await bucket.put(key, file, { sha256: meta.sha256, httpMetadata: { contentType: "application/pdf" } });
    if (!object) throw new ApiFailure("INTERNAL");
    written.push(key);
    const texts = await bucket.put(textsKey, JSON.stringify(meta.pageTexts), { httpMetadata: { contentType: "application/json" } });
    if (!texts) throw new ApiFailure("INTERNAL");
    written.push(textsKey);
    keepObjects = true;
    // The guideline row and its history row commit together (FR-HIST-01).
    const row = await db.transaction(async (tx) => {
      const [inserted] = await tx.insert(schema.guideline).values({
        id, code, title, versionLabel, kind: meta.kind, language: meta.language, r2Key: key,
        sha256: meta.sha256, originalName: file.name, pageTextsR2Key: textsKey,
        pageCount: meta.pageCount, ingestionStatus: "pending", createdBy: actor.userId,
      }).onConflictDoNothing({ target: [schema.guideline.code, schema.guideline.versionLabel] }).returning();
      if (!inserted) return null;
      await tx.insert(schema.auditEvent).values({
        action: "GUIDELINE_UPLOADED", outcome: "ok", actorId: actor.userId, actorRoles: ["org_admin"], requestId,
        detail: { guidelineId: inserted.id, code, versionLabel, pageCount: meta.pageCount, sha256: meta.sha256 },
      });
      return inserted;
    });
    if (!row) {
      keepObjects = false;
      throw new ApiFailure("VALIDATION_FAILED", "A guideline already uses that code and version.");
    }
    return { guideline: guidelineDto(row), pageTexts: meta.pageTexts };
  } catch (error) {
    if (!keepObjects) await Promise.allSettled(written.map((stored) => bucket.delete(stored)));
    if (error instanceof Error && /\(10037\)|SHA-256 checksum .*did not match/i.test(error.message)) throw new ApiFailure("HASH_MISMATCH");
    throw error;
  }
}

export async function readPageTexts(bucket: GuidelineBucket, key: string): Promise<string[]> {
  const file = await bucket.get(key);
  if (!file) {
    // Seeded guidelines (Data.md §9) do not copy PDFs/page JSON into local/empty R2 buckets.
    if (key.startsWith("seed/")) return [];
    throw new ApiFailure("NOT_FOUND");
  }
  const raw: unknown = await file.json();
  if (!Array.isArray(raw) || raw.some((entry) => typeof entry !== "string")) throw new ApiFailure("INTERNAL");
  return raw;
}

export async function extractGuideline(db: Db, guideline: Guideline, pageTexts: readonly string[], provider?: GuidelineExtractor) {
  if (guideline.ingestionStatus !== "pending") return;
  const known = guideline.code === "NF-BG" ? parseNfBgPages(pageTexts) : [];
  if (known.length === 0 && !provider) return;
  const drafts: readonly ModelDraft[] = known.length > 0 ? known : await provider!(pageTexts);
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(schema.guideline).where(eq(schema.guideline.id, guideline.id)).for("update");
    if (!current || current.ingestionStatus !== "pending") return;
    await installGuidelineDrafts(tx, guideline, drafts);
  });
}

export async function insertGuidelineDrafts(tx: Pick<Db, "insert">, guideline: Guideline, drafts: readonly ModelDraft[]) {
  if (drafts.length) {
    await tx.insert(schema.rule).values(drafts.map((draft): typeof schema.rule.$inferInsert => ({
      ...draft,
      guidelineId: guideline.id,
      status: "draft",
      checkType: draft.checkType ?? (guideline.kind === "regulation" ? "mas" : draft.code.startsWith("NF-LG") ? "logo" : "brand"),
      appliesTo: draft.appliesTo ?? (draft.code.startsWith("NF-OP") ? "process" : "asset"),
      severity: draft.severity ?? "major",
    }))).onConflictDoNothing({ target: [schema.rule.guidelineId, schema.rule.code] });
  }
}

async function installGuidelineDrafts(tx: Pick<Db, "insert" | "update">, guideline: Guideline, drafts: readonly ModelDraft[]) {
  await insertGuidelineDrafts(tx, guideline, drafts);
  await tx.update(schema.guideline).set({ ingestionStatus: drafts.length ? "in_review" : "failed" })
    .where(eq(schema.guideline.id, guideline.id));
}

/** The stored guideline PDF; the route lets only org admins in (FR-RULE-04, ADR-067). */
export async function readGuidelineFile(db: Db, guidelineId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(guidelineId)) throw new ApiFailure("NOT_FOUND");
  const [row] = await db.select({ key: schema.guideline.r2Key, name: schema.guideline.originalName }).from(schema.guideline)
    .where(eq(schema.guideline.id, guidelineId));
  if (!row) throw new ApiFailure("NOT_FOUND");
  return row;
}
