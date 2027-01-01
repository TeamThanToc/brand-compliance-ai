import { enqueueGuideline } from "./work.js";
import { parseNfBgPages } from "../../../../../packages/domain/src/rules/extraction.js";
import { bindPackRoutes } from "./pack-routes.js";
import { ruleRoutes, UPLOAD_LIMITS } from "@bcai/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { bindRoute } from "../../bind.js";
import type { AppEnv } from "../../env.js";
import { afterRequest } from "../../request-db.js";
import { ApiFailure } from "../../errors.js";
import { extractGuideline, guidelineBucket, listGuidelines, readGuidelineFile, storeGuideline, withRulesDb, type GuidelineExtractor } from "./guidelines.js";
import { streamStored } from "../../stored-files.js";

const [list, upload] = ruleRoutes;
const guidelineFile = ruleRoutes.find((route) => route.operationId === "getGuidelineFile")!;
const flag = { flag: "rules.enabled" };

export function createRulesRoutes(extractor?: GuidelineExtractor) {
  const app = new Hono<AppEnv>();
  app.use(upload.path, bodyLimit({
    maxSize: UPLOAD_LIMITS.guidelineBytes + 2 * 1024 * 1024,
    onError: () => { throw new ApiFailure("FILE_TOO_LARGE"); },
  }));
  bindRoute(app, list, (c) => withRulesDb(c.env, async (db) => c.json(await listGuidelines(db))), flag);
  bindRoute(app, guidelineFile, async (c, { params }) => {
    const file = await withRulesDb(c.env, (db) => readGuidelineFile(db, params.guidelineId));
    return streamStored(c.env, file.key, file.name, "inline", "application/pdf");
  }, flag);
  bindRoute(app, upload, async (c, { session }) => {
    if (!session) throw new ApiFailure("FORBIDDEN");
    const { guideline, pageTexts } = await withRulesDb(c.env, (db) => storeGuideline(db, guidelineBucket(c.env), session, c.req.raw, c.get("requestId")));
    const template = guideline.code === "NF-BG" && parseNfBgPages(pageTexts).length > 0;
    if (!template && !extractor) {
      await enqueueGuideline(c.env, guideline.id).catch(() => {
        c.get("log").error("guideline_queue_send_failed", { guidelineId: guideline.id });
      });
      return c.json(guideline, 201);
    }
    const job = withRulesDb(afterRequest(c.env), (db) => extractGuideline(db, guideline, pageTexts, extractor))
      .catch(() => c.get("log").error("guideline_extraction_failed", { guidelineId: guideline.id }));
    let execution: { waitUntil(promise: Promise<unknown>): void } | undefined;
    try {
      execution = c.executionCtx;
    } catch {
      // Hono can be run without a Worker execution context, for example in integration tests.
    }
    if (execution) execution.waitUntil(job);
    else await job;
    return c.json(guideline, 201);
  }, flag);
  bindPackRoutes(app);
  return app;
}

export default createRulesRoutes();
