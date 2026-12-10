// Owner: Leader (Ownership.md). Health endpoints (FR-OPS-01).
import { Hono } from "hono";
import { opsRoutes, type DeepHealthResponse } from "@bcai/contracts";
import type { AppEnv } from "../../env.js";
import { bindRoute } from "../../bind.js";

const getHealth = opsRoutes.find((r) => r.operationId === "getHealth")!;
const runDeepHealthCheck = opsRoutes.find((r) => r.operationId === "runDeepHealthCheck")!;
const getFeatureFlags = opsRoutes.find((r) => r.operationId === "getFeatureFlags")!;
const app = new Hono<AppEnv>();

// Liveness: version and time only; no database, R2 or provider access (ADR-035).
bindRoute(app, getHealth, (c) => {
  const deps = c.get("deps");
  return c.json({ ok: true as const, version: c.env?.APP_VERSION ?? deps.version, time: deps.now().toISOString() });
});

// Public runtime flags from the feature_flag table (Data.md §3.6, DevOps-SRE.md §3).
bindRoute(app, getFeatureFlags, async (c) => {
  const flags = (await c.get("deps").flags.listAll?.(c.env)) ?? {};
  c.header("Cache-Control", "no-store");
  return c.json({ flags });
});

async function timed<T>(probe: () => Promise<T>) {
  const started = Date.now();
  try {
    const value = await probe();
    return { ok: true, latencyMs: Date.now() - started, value };
  } catch {
    return { ok: false, latencyMs: Date.now() - started, value: undefined };
  }
}

// Deep check for people (org admins), used by hand to warm up before a demo.
bindRoute(app, runDeepHealthCheck, async (c) => {
  const { probes, now } = c.get("deps");
  const [database, r2, llm] = await Promise.all([
    timed(() => probes.database(c.env)),
    timed(() => probes.r2(c.env)),
    timed(() => probes.llmProvider(c.env)),
  ]);
  const body: DeepHealthResponse = {
    ok: database.ok && r2.ok && llm.ok,
    checkedAt: now().toISOString(),
    checks: {
      database: { ok: database.ok, latencyMs: database.latencyMs },
      r2: { ok: r2.ok, latencyMs: r2.latencyMs },
      llmProvider: { ok: llm.ok, provider: llm.value?.provider ?? "unknown", latencyMs: llm.latencyMs },
    },
  };
  return c.json(body);
});

export default app;
