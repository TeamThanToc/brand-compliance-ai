import { reviewRoutes } from "@bcai/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { bindRoute } from "../../bind.js";
import type { AppEnv } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { submitReviewDecision } from "./decision-repository.js";
import { readDecisionRequest } from "./decision-request.js";
import { readQueueCandidates } from "./queue-repository.js";
import { listQueue } from "./queue.js";

const listReviewQueue = reviewRoutes.find((route) => route.operationId === "listReviewQueue")!;
const submitDecision = reviewRoutes.find((route) => route.operationId === "submitDecision")!;
const app = new Hono<AppEnv>();

bindRoute(app, listReviewQueue, async (c, { query, session }) => {
  if (!session) throw new ApiFailure("FORBIDDEN");
  const candidates = await readQueueCandidates(session.userId, c.env);
  return c.json(listQueue(candidates, session.userId, {
    ...query,
    // The shared contract's Boolean coercion treats a nonempty "false" as true.
    escalatedOnly: query.escalatedOnly && c.req.query("escalatedOnly") !== "false",
  }));
}, { flag: "review.enabled" });

app.use(submitDecision.path, bodyLimit({
  maxSize: 65_536,
  onError: () => { throw new ApiFailure("FILE_TOO_LARGE"); },
}));

bindRoute(app, submitDecision, async (c, { session, params }) => {
  if (!session) throw new ApiFailure("FORBIDDEN");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.versionId)) throw new ApiFailure("NOT_FOUND");
  const data = await readDecisionRequest(c.req.raw);
  const saved = await submitReviewDecision(c.env, {
    ...data,
    versionId: params.versionId,
    session,
    requestId: c.get("requestId"),
    now: c.get("deps").now(),
  });
  return c.json(saved, 201);
}, { flag: "review.enabled" });

export default app;
