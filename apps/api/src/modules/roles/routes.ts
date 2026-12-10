import { Hono } from "hono";
import { campaignRoutes } from "@bcai/contracts";
import type { AppEnv } from "../../env.js";
import { bindModuleRoute } from "./bind.js";
import { historyFor } from "./history.js";
import { createMemberService } from "./members.js";
const app = new Hono<AppEnv>();
const list = campaignRoutes.find((r) => r.operationId === "listCampaignMembers")!;
const update = campaignRoutes.find((r) => r.operationId === "updateMemberRoles")!;
bindModuleRoute(app, list, "roles.enabled", (db, actor, { params }, c) => {
  const { recordEvent, recordDenied } = historyFor(c.get("deps"), c.env);
  return createMemberService(db, recordEvent, recordDenied).list(actor, params.campaignId);
});
bindModuleRoute(app, update, "roles.enabled", (db, actor, { params, body }, c) => {
  const { recordEvent, recordDenied } = historyFor(c.get("deps"), c.env);
  return createMemberService(db, recordEvent, recordDenied).update(actor, params.campaignId, params.userId, body.roles);
});
export default app;
