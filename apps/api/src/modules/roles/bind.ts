import type { Context } from "hono";
import type { RouteDef } from "@bcai/contracts";
import { bindRoute, type RouteInput } from "../../bind.js";
import type { AppEnv, ModuleApp } from "../../env.js";
import { withModuleDb } from "./database.js";
import type { TransactionalStore } from "./database.js";
import { ApiFailure } from "../../errors.js";

export function bindModuleRoute<R extends RouteDef>(
  app: ModuleApp, route: R, flag: string,
  run: (db: TransactionalStore, actor: { userId: string; requestId: string }, input: RouteInput<R>, c: Context<AppEnv>) => Promise<unknown>,
) {
  bindRoute(app, route, async (c, input) => {
    if (!input.session) throw new ApiFailure("FORBIDDEN");
    const actor = { userId: input.session.userId, requestId: c.get("requestId") };
    const result = await withModuleDb(c.env, (db) => run(db, actor, input, c));
    return route.success.status === 204 ? c.body(null, 204) : c.json(result, route.success.status);
  }, { flag });
}
