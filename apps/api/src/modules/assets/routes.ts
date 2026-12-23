import { requestDb } from "../../request-db.js";
import { readVersionComparison } from "./comparison.js";
import { enqueueScoring, submitVersion } from "./submit.js";
import { addClaim, deleteClaim, readClaimForm, updateClaim, updateSubmission } from "./submission.js";
import { Hono } from "hono";
import type { Context } from "hono";
import { assetRoutes, SubmitBodySchema } from "@bcai/contracts";
import { type Db } from "@bcai/db";
import { signVersionFileLink, verifyVersionFileLink } from "../../../../../packages/domain/src/assets/signed-file-links.js";
import { bindRoute } from "../../bind.js";
import type { AppEnv, Bindings, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { listVersions, readClaimSource, readVersion, versionDetail } from "./data.js";
import { streamStored } from "../../stored-files.js";
import { discardDraft, recordAssetEvent, uploadVersion, type AssetBucket } from "./mutations.js";

const list = assetRoutes.find((route) => route.operationId === "getAssetWithVersions")!;
const upload = assetRoutes.find((route) => route.operationId === "uploadVersion")!;
const detail = assetRoutes.find((route) => route.operationId === "getVersionDetail")!;
const fileUrl = assetRoutes.find((route) => route.operationId === "getVersionFileUrl")!;
const file = assetRoutes.find((route) => route.operationId === "getFile")!;
const record = assetRoutes.find((route) => route.operationId === "updateSubmissionRecord")!;
const add = assetRoutes.find((route) => route.operationId === "addClaim")!;
const edit = assetRoutes.find((route) => route.operationId === "updateClaim")!;
const remove = assetRoutes.find((route) => route.operationId === "deleteClaim")!;
const submit = assetRoutes.find((route) => route.operationId === "submitVersion")!;
const discard = assetRoutes.find((route) => route.operationId === "discardDraft")!;
const compare = assetRoutes.find((route) => route.operationId === "getVersionComparison")!;
const claimSource = assetRoutes.find((route) => route.operationId === "getClaimSourceFile")!;
const app = new Hono<AppEnv>();
const flag = { flag: "assets.enabled" };

export async function withAssetDb<T>(env: Bindings, run: (db: Db) => Promise<T>) {
  if (!env?.DATABASE_URL) throw new ApiFailure("INTERNAL");
  const { db, close } = requestDb(env);
  try {
    return await run(db);
  } finally {
    await close();
  }
}

function currentUser(session: Session | null): Session {
  if (!session) throw new ApiFailure("FORBIDDEN");
  return session;
}

function assetBucket(env: Bindings): AssetBucket {
  const bucket = env?.BUCKET;
  if (!bucket || !("put" in bucket) || !("get" in bucket) || !("delete" in bucket)) throw new ApiFailure("INTERNAL");
  if (typeof bucket.put !== "function" || typeof bucket.get !== "function" || typeof bucket.delete !== "function") {
    throw new ApiFailure("INTERNAL");
  }
  return bucket as AssetBucket;
}

async function fileSigningKey(env: Bindings) {
  const binding = env && "BETTER_AUTH_SECRET" in env ? env.BETTER_AUTH_SECRET : undefined;
  if (typeof binding !== "string" || !binding) throw new ApiFailure("INTERNAL");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(binding), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const now = (c: Context<AppEnv>) => c.get("deps").now();

app.use(file.path, async (c, next) => {
  const logger = c.get("log");
  c.set("log", {
    info: (event, fields) => logger.info(event, event === "request" ? { ...fields, path: file.path } : fields),
    error: logger.error,
  });
  await next();
});

bindRoute(app, list, (c, { params, session }) =>
  withAssetDb(c.env, async (db) => c.json(await listVersions(db, currentUser(session), params.campaignId, params.assetId, now(c)))), flag);

bindRoute(app, upload, (c, { params, session }) =>
  withAssetDb(c.env, async (db) => c.json(
    await uploadVersion(db, assetBucket(c.env), currentUser(session), params.assetId, c.req.raw, now(c), c.get("requestId")),
    201,
  )), flag);

bindRoute(app, detail, (c, { params, session }) =>
  withAssetDb(c.env, async (db) => c.json(await versionDetail(db, currentUser(session), params.versionId))), flag);

bindRoute(app, compare, (c, { params, session }) =>
  withAssetDb(c.env, async (db) => c.json(await readVersionComparison(db, currentUser(session), params.versionId))), flag);

bindRoute(app, fileUrl, (c, { params, query, session }) =>
  withAssetDb(c.env, async (db) => {
    const user = currentUser(session);
    const { version } = await readVersion(db, user, params.versionId);
    const key = await fileSigningKey(c.env);
    const { token, expiresAt } = await signVersionFileLink(key, { userId: user.userId, versionId: version.id, kind: query.kind }, now(c));
    c.header("Cache-Control", "private, no-store");
    return c.json({ url: "/api/files/" + token, expiresAt });
  }), flag);

bindRoute(app, file, async (c, { params, session }) => {
  const user = currentUser(session);
  const key = await fileSigningKey(c.env);
  const link = await verifyVersionFileLink(key, params.token, user.userId, now(c));
  if (!link) throw new ApiFailure("NOT_FOUND");
  return withAssetDb(c.env, async (db) => {
    const { asset, campaign, roles, version } = await readVersion(db, user, link.versionId);
    const object = await assetBucket(c.env).get(version.r2Key);
    if (!object) throw new ApiFailure("NOT_FOUND");
    try {
      if (link.kind === "attachment") {
        await recordAssetEvent(db, {
          user, roles, requestId: c.get("requestId"), campaignId: campaign.id, assetId: asset.id, versionId: version.id,
        }, "FILE_DOWNLOADED", { fileSha256: version.sha256 });
      }
      const filename = encodeURIComponent(version.originalName).replace(/['()*]/g, (character) =>
        "%" + character.charCodeAt(0).toString(16).toUpperCase());
      return new Response(object.body, {
        headers: {
          "Content-Type": version.mime,
          "Content-Length": String(object.size),
          "Content-Disposition": link.kind + "; filename*=UTF-8''" + filename,
          "Cache-Control": "private, no-store",
          "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'self'",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      void object.body.cancel().catch(() => undefined);
      throw error;
    }
  });
}, flag);

bindRoute(app, discard, (c, { params, body, session }) =>
  withAssetDb(c.env, async (db) => c.json(
    await discardDraft(db, currentUser(session), params.versionId, body.reason, now(c), c.get("requestId")),
  )), flag);

bindRoute(app, record, (c, { params, body, session }) => withAssetDb(c.env, async (db) =>
  c.json(await updateSubmission(db, currentUser(session), params.versionId, body, now(c), c.get("requestId")))), flag);

bindRoute(app, add, async (c, { params, session }) => {
  const { input, file } = await readClaimForm(c.req.raw);
  return withAssetDb(c.env, async (db) => c.json(await addClaim(
    db, file ? assetBucket(c.env) : undefined, currentUser(session), params.versionId, input, file, now(c), c.get("requestId"),
  ), 201));
}, flag);

bindRoute(app, edit, (c, { params, body, session }) => withAssetDb(c.env, async (db) =>
  c.json(await updateClaim(db, currentUser(session), params.versionId, params.claimId, body, now(c), c.get("requestId")))), flag);

bindRoute(app, remove, (c, { params, session }) => withAssetDb(c.env, async (db) => {
  await deleteClaim(db, currentUser(session), params.versionId, params.claimId, now(c), c.get("requestId"));
  return c.body(null, 204);
}), flag);

bindRoute(app, submit, async (c, { params, session }) => {
  const user = currentUser(session);
  // The body is optional (ADR-071): a client that measured nothing sends none.
  const text = await c.req.text();
  let raw: unknown = {};
  try {
    if (text) raw = JSON.parse(text);
  } catch {
    throw new ApiFailure("VALIDATION_FAILED");
  }
  const body = SubmitBodySchema.safeParse(raw);
  if (!body.success) throw new ApiFailure("VALIDATION_FAILED");
  const { result, enqueue } = await withAssetDb(c.env, (db) =>
    submitVersion(db, user, params.versionId, c.req.header("Idempotency-Key"), now(c), c.get("requestId"), body.data.measurements));
  if (enqueue) await enqueueScoring(c.env, params.versionId);
  return c.json(result);
}, flag);

bindRoute(app, claimSource, async (c, { params, session }) => {
  const source = await withAssetDb(c.env, (db) => readClaimSource(db, currentUser(session), params.versionId, params.claimId));
  return streamStored(c.env, source.key, source.name, "attachment");
}, flag);

export default app;
