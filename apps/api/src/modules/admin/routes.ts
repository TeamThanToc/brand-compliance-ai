import { adminRoutes } from "@bcai/contracts";
import { Hono } from "hono";
import { bindRoute } from "../../bind.js";
import type { AppDeps, AppEnv } from "../../env.js";
import { readAiUsage, type ReadAiTelemetry } from "./usage.js";

declare module "../../env.js" {
  interface AppDeps { readAiTelemetry?: ReadAiTelemetry }
}

export function createAdminRoutes(read = readAiUsage) {
  const app = new Hono<AppEnv>();
  const [, getAiUsageStatus] = adminRoutes;
  bindRoute(app, getAiUsageStatus, async (c) => {
    const deps: AppDeps & { readAiTelemetry?: ReadAiTelemetry } = c.get("deps");
    return c.json(await read(c.env, deps.now(), deps.readAiTelemetry));
  }, { flag: "admin.enabled" });
  return app;
}

export default createAdminRoutes();
