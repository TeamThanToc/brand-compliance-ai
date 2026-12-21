import { Hono, type Context } from "hono";
import { uuidv7 } from "@bcai/db";
import type { AppEnv } from "../../env.js";
import { bindModuleRoute } from "../roles/bind.js";
import { historyFor } from "../roles/history.js";
import { createCampaignService } from "./campaigns.js";
import { campaignRoute as route } from "./contract-route.js";
import { addReferenceRoutes } from "./reference-routes.js";

type Dependencies = Parameters<typeof createCampaignService>[1];
declare module "../../env.js" {
  interface AppDeps { campaignAssets?: Pick<Dependencies, "createAsset" | "overallBands"> }
}
const app = new Hono<AppEnv>();
const flag = "campaigns.enabled";
const list = route("listCampaigns");
const create = route("createCampaign");
const overview = route("getCampaignOverview");
const update = route("updateCampaign");
const asset = route("createAsset");
function service(db: Parameters<typeof createCampaignService>[0], c: Context<AppEnv>) {
  const deps = c.get("deps");
  function missing(): never { throw new Error("Campaign asset integration is not configured"); }
  return createCampaignService(db, {
    newId: uuidv7, now: deps.now, ...historyFor(deps, c.env),
    createAsset: deps.campaignAssets?.createAsset ?? missing,
    overallBands: deps.campaignAssets?.overallBands ?? missing,
  });
}
bindModuleRoute(app, list, flag, (db, actor, _, c) => service(db, c).list(actor));
bindModuleRoute(app, create, flag, (db, actor, { body }, c) => service(db, c).create(actor, body));
bindModuleRoute(app, overview, flag, (db, actor, { params, query }, c) =>
  service(db, c).overview(actor, params.campaignId, query));
bindModuleRoute(app, update, flag, (db, actor, { params, body }, c) =>
  service(db, c).update(actor, params.campaignId, body));
bindModuleRoute(app, asset, flag, (db, actor, { params, body }, c) =>
  service(db, c).createAsset(actor, params.campaignId, body));
addReferenceRoutes(app);
export default app;
