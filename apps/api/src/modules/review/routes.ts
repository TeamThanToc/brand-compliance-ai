import { UPLOAD_LIMITS, reviewRoutes } from "@bcai/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { bindRoute } from "../../bind.js";
import type { AppEnv } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { readOverrideRate } from "./analytics.js";
import { submitReviewDecision } from "./decision-repository.js";
import { readDecisionRequest } from "./decision-request.js";
import { readEscalations } from "./escalations.js";
import { readDecisionEvidence } from "./evidence.js";
import { withReviewDb } from "./review-db.js";
import { streamStored } from "../../stored-files.js";
import { readQueueCandidates } from "./queue-repository.js";
import { listQueue } from "./queue.js";

const listReviewQueue = reviewRoutes.find((route) => route.operationId === "listReviewQueue")!;
const submitDecision = reviewRoutes.find((route) => route.operationId === "submitDecision")!;
const listEscalations = reviewRoutes.find((route) => route.operationId === "listEscalations")!;
const getOverrideRate = reviewRoutes.find((route) => route.operationId === "getOverrideRateAnalytics")!;
const getEvidence = reviewRoutes.find((route) => route.operationId === "getDecisionEvidence")!;
const app = new Hono<AppEnv>();
const reviewFlag = { flag: "review.enabled" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

app.use(submitDecision.path, bodyLimit({
  maxSize: UPLOAD_LIMITS.evidenceBytes + 65_536,
  onError: () => { throw new ApiFailure("FILE_TOO_LARGE"); },
}));

bindRoute(app, listReviewQueue, async (c, { query, session }) => {
  if (!session) throw new ApiFailure("FORBIDDEN");
  const candidates = await readQueueCandidates(session.userId, c.env);
  return c.json(listQueue(candidates, session.userId, {
    ...query,
    // The shared contract's Boolean coercion treats a nonempty "false" as true.
    escalatedOnly: query.escalatedOnly && c.req.query("escalatedOnly") !== "false",
  }));
}, reviewFlag);

bindRoute(app, submitDecision, async (c, { session, params }) => {
  if (!session) throw new ApiFailure("FORBIDDEN");
  if (!uuid.test(params.versionId)) throw new ApiFailure("NOT_FOUND");
  const data = await readDecisionRequest(c.req.raw);
  const result = await submitReviewDecision(c.env, {
    ...data,
    versionId: params.versionId,
    session,
    requestId: c.get("requestId"),
    now: c.get("deps").now(),
    appOrigin: new URL(c.req.url).origin,
  });
  return c.json(result, 201);
}, reviewFlag);

bindRoute(app, listEscalations, async (c, { session }) => {
  if (!session) throw new ApiFailure("FORBIDDEN");
  return c.json(await readEscalations(c.env, session.userId));
}, reviewFlag);

bindRoute(app, getOverrideRate, async (c, { session, query }) => {
  if (!session) throw new ApiFailure("FORBIDDEN");
  if (query.campaignId && !uuid.test(query.campaignId)) throw new ApiFailure("FORBIDDEN");
  return c.json(await readOverrideRate(c.env, session, query, c.get("deps").now()));
}, reviewFlag);

bindRoute(app, getEvidence, async (c, { session, params }) => {
  if (!session) throw new ApiFailure("FORBIDDEN");
  const evidence = await withReviewDb(c.env, (db) => readDecisionEvidence(db, session, params.decisionId));
  return streamStored(c.env, evidence.key, evidence.name, "attachment");
}, reviewFlag);

export default app;
