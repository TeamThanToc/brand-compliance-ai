import { reviewRoutes } from "@bcai/contracts";
import { Hono } from "hono";
import { bindRoute } from "../../bind.js";
import type { AppEnv } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { readQueueCandidates } from "./queue-repository.js";
import { listQueue } from "./queue.js";

const [listReviewQueue] = reviewRoutes;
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

export default app;
