// Owner: Leader (Ownership.md). Builds the Hono app: request id, log, session, one error shape,
// then every module's routes (src/modules.gen.ts, ADR-057).
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorCode } from "@bcai/contracts";
import type { AppDeps, AppEnv, LogFields, Logger, ModuleApp } from "./env.js";
import { ApiFailure, apiError } from "./errors.js";
import { moduleApps } from "./modules.gen.js";

// Browser protections (NFR-SEC-04). apps/web/public/_headers sends the same set for the static app: keep them equal.
const SECURITY_HEADERS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob:; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
} as const;
const SAFE_METHOD = /^(GET|HEAD|OPTIONS)$/;
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

function makeLogger(deps: AppDeps, requestId: string): Logger {
  const write = (level: string, event: string, fields: LogFields = {}) =>
    deps.logSink({ level, event, requestId, time: deps.now().toISOString(), ...fields });
  return { info: (e, f) => write("info", e, f), error: (e, f) => write("error", e, f) };
}

const STATUS_CODE: Record<number, ApiErrorCode> = { 400: "VALIDATION_FAILED", 403: "FORBIDDEN", 404: "NOT_FOUND", 429: "RATE_LIMITED" };

/**
 * True when Postgres refused a value that is not a UUID (SQLSTATE 22P02 on a uuid column), for example a
 * mistyped id in a link. No row can have that id, so the answer is NOT_FOUND, not INTERNAL. Drizzle wraps
 * the driver's error, so the cause chain is followed a few steps.
 */
function isMalformedUuid(err: unknown): boolean {
  for (let e = err, depth = 0; e && typeof e === "object" && depth < 5; e = (e as { cause?: unknown }).cause, depth++) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    if (code === "22P02" && typeof message === "string" && message.includes("type uuid")) return true;
  }
  return false;
}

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

  // Browser protections (NFR-SEC-04). The static app gets the same headers from apps/web/public/_headers.
  app.use("*", async (c, next) => {
    await next();
    // A route that sets its own header (a download's `sandbox` CSP, NFR-SEC-05) keeps it.
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!c.res.headers.has(name)) c.header(name, value);
  });

  // Origin check on state-changing requests (NFR-SEC-04). Browsers always send Origin (and Sec-Fetch-Site) on a
  // cross-site POST, PUT, PATCH or DELETE; a request that says it comes from another origin is refused. Calls with
  // neither header (server to server, tests) carry no cookie a third-party page could ride on.
  app.use("/api/*", async (c, next) => {
    if (!SAFE_METHOD.test(c.req.method)) {
      const origin = c.req.header("origin");
      const site = c.req.header("sec-fetch-site");
      if ((origin && origin !== new URL(c.req.url).origin) || (site && site !== "same-origin" && site !== "none")) {
        throw new ApiFailure("FORBIDDEN");
      }
    }
    await next();
  });

  // The liveness and public flags checks must not resolve a user session (ADR-035, AC-OPS-01.1).
  app.use("/api/*", async (c, next) => {
    // Sign-in independently verifies credentials after the origin and per-email checks.
    // Resolving a stale cookie here would initialise Better Auth twice.
    const signingIn = c.req.method === "POST" && c.req.path === "/api/auth/sign-in/email";
    if (!signingIn && c.req.path !== "/api/health" && c.req.path !== "/api/flags") {
      c.set("session", await deps.resolveSession(c.req.raw, c.env));
    }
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
    if (isMalformedUuid(err)) return apiError(c, "NOT_FOUND");
    // Unknown error: log its kind only (no message, it may hold SQL or provider text) and answer INTERNAL.
    c.get("log").error("unhandled_error", { kind: err.name });
    return apiError(c, "INTERNAL");
  });

  return app;
}
