import { ruleRoutes } from "@bcai/contracts";
import type { Hono } from "hono";
import { bindRoute } from "../../bind.js";
import type { AppEnv, Bindings, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { guidelineBucket, readPageTexts, withRulesDb } from "./guidelines.js";
import { approveDraftRule, changeDraftRule, guidelineRules, listPacks, publishPack, retireApprovedRule, revokePack } from "./packs.js";

const [, , listRules, editRule, approveRule, retireRule, list, publish, revoke] = ruleRoutes;
const flag = { flag: "rules.enabled" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidParam(value: string): string {
  if (!UUID.test(value)) throw new ApiFailure("NOT_FOUND");
  return value;
}

function user(session: Session | null) {
  if (!session) throw new ApiFailure("FORBIDDEN");
  return session;
}

const pages = (env: Bindings) => (key: string) => readPageTexts(guidelineBucket(env), key);

export function bindPackRoutes(app: Hono<AppEnv>) {
  bindRoute(app, listRules, (c, { params }) => withRulesDb(c.env, async (db) =>
    c.json(await guidelineRules(db, uuidParam(params.guidelineId), pages(c.env)))), flag);

  bindRoute(app, editRule, (c, { params, body, session }) => withRulesDb(c.env, async (db) =>
    c.json(await changeDraftRule(db, user(session), c.get("requestId"), uuidParam(params.ruleId), body, pages(c.env)))), flag);

  bindRoute(app, approveRule, (c, { params, body, session }) => withRulesDb(c.env, async (db) =>
    c.json(await approveDraftRule(db, user(session), c.get("requestId"), uuidParam(params.ruleId), body, c.get("deps").now(), pages(c.env)))), flag);

  bindRoute(app, retireRule, (c, { params, session }) => withRulesDb(c.env, async (db) =>
    c.json(await retireApprovedRule(db, user(session), c.get("requestId"), uuidParam(params.ruleId), pages(c.env)))), flag);

  bindRoute(app, list, (c, { session }) => withRulesDb(c.env, async (db) => c.json(await listPacks(db, user(session)))), flag);
  bindRoute(app, publish, (c, { body, session }) => withRulesDb(c.env, async (db) =>
    c.json(await publishPack(db, user(session), c.get("requestId"), body, c.get("deps").now()), 201)), flag);

  bindRoute(app, revoke, (c, { params, body, session }) => withRulesDb(c.env, async (db) =>
    c.json(await revokePack(db, user(session), c.get("requestId"), uuidParam(params.packId), body.reason))), flag);
}
