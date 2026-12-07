import { adminRoutes } from "@bcai/contracts";
import { Hono } from "hono";
import { bindRoute } from "../../bind.js";
import type { AppEnv } from "../../env.js";
import { readAiUsage } from "./usage.js";

export function createAdminRoutes(read = readAiUsage) {
  const app = new Hono<AppEnv>();
  const [, getAiUsageStatus] = adminRoutes;
  bindRoute(app, getAiUsageStatus, async (c) => c.json(await read(c.env, c.get("deps").now())), { flag: "admin.enabled" });
  return app;
}

export default createAdminRoutes();
