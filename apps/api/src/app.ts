// Owner: Leader (Ownership.md). Builds the Hono app: request id, log, session, one error shape,
// then every module's routes (src/modules.gen.ts, ADR-057).
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorCode } from "@bcai/contracts";
import type { AppDeps, AppEnv, LogFields, Logger, ModuleApp } from "./env.js";
import { ApiFailure, apiError } from "./errors.js";
import { moduleApps } from "./modules.gen.js";

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

function makeLogger(deps: AppDeps, requestId: string): Logger {
  const write = (level: string, event: string, fields: LogFields = {}) =>
    deps.logSink({ level, event, requestId, time: deps.now().toISOString(), ...fields });
  return { info: (e, f) => write("info", e, f), error: (e, f) => write("error", e, f) };
}

const STATUS_CODE: Record<number, ApiErrorCode> = { 400: "VALIDATION_FAILED", 403: "FORBIDDEN", 404: "NOT_FOUND", 429: "RATE_LIMITED" };

/** @param extraApps more route apps, for tests only. */
export function createApp(deps: AppDeps, extraApps: readonly ModuleApp[] = []) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : deps.newRequestId();
    c.set("requestId", requestId);
    c.set("deps", deps);
    c.set("log", makeLogger(deps, requestId));
    c.set("session", null);
    const started = Date.now();
    await next();
    c.header("x-request-id", requestId);
    c.get("log").info("request", { method: c.req.method, path: c.req.path, status: c.res.status, ms: Date.now() - started });
  });

  // The liveness check must not touch the database (ADR-035, AC-OPS-01.1), so it skips the session.
  app.use("/api/*", async (c, next) => {
    if (c.req.path !== "/api/health") c.set("session", await deps.resolveSession(c.req.raw, c.env));
    await next();
  });

  for (const m of [...moduleApps, ...extraApps]) app.route("/", m);

  app.notFound((c) => apiError(c, "NOT_FOUND"));

  app.onError((err, c) => {
    if (err instanceof ApiFailure) return apiError(c, err.code, err.message);
    if (err instanceof HTTPException) {
      const code = STATUS_CODE[err.status] ?? "INTERNAL";
      if (code !== "INTERNAL") return apiError(c, code);
    }
    // Unknown error: log its kind only (no message, it may hold SQL or provider text) and answer INTERNAL.
    c.get("log").error("unhandled_error", { kind: err.name });
    return apiError(c, "INTERNAL");
  });

  return app;
}
