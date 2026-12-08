import { Hono } from "hono";
import { campaignRoutes } from "@bcai/contracts";
import { uuidv7 } from "@bcai/db";
import type { AppEnv } from "../../env.js";
import { bindModuleRoute } from "../roles/bind.js";
import { historyFor } from "../roles/history.js";
import { createCampaignService } from "./campaigns.js";
import { addReferenceRoutes } from "./reference-routes.js";

type Dependencies = Parameters<typeof createCampaignService>[1];
declare module "../../env.js" {
  interface AppDeps { campaignAssets?: Pick<Dependencies, "createAsset" | "overallBands"> }
}
const app = new Hono<AppEnv>();
const flag = "campaigns.enabled";
type CampaignRoute = (typeof campaignRoutes)[number];
const route = <Id extends CampaignRoute["operationId"]>(operationId: Id) =>
  campaignRoutes.find((r): r is Extract<CampaignRoute, { operationId: Id }> => r.operationId === operationId)!;
const list = route("listCampaigns");
const create = route("createCampaign");
const overview = route("getCampaignOverview");
const update = route("updateCampaign");
const asset = route("createAsset");
function service(db: Parameters<typeof createCampaignService>[0], deps: AppEnv["Variables"]["deps"]) {
  function missing(): never { throw new Error("Campaign asset integration is not configured"); }
  return createCampaignService(db, {
    newId: uuidv7, ...historyFor(deps),
    createAsset: deps.campaignAssets?.createAsset ?? missing,
    overallBands: deps.campaignAssets?.overallBands ?? missing,
  });
}
bindModuleRoute(app, list, flag, (db, actor, _, c) => service(db, c.get("deps")).list(actor));
bindModuleRoute(app, create, flag, (db, actor, { body }, c) => service(db, c.get("deps")).create(actor, body));
bindModuleRoute(app, overview, flag, (db, actor, { params, query }, c) =>
  service(db, c.get("deps")).overview(actor, params.campaignId, query));
bindModuleRoute(app, update, flag, (db, actor, { params, body }, c) =>
  service(db, c.get("deps")).update(actor, params.campaignId, body));
bindModuleRoute(app, asset, flag, (db, actor, { params, body }, c) =>
  service(db, c.get("deps")).createAsset(actor, params.campaignId, body));
addReferenceRoutes(app);
export default app;
