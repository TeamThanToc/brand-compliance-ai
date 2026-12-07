// Owner: Leader (Ownership.md). Health endpoints (FR-OPS-01).
import { Hono } from "hono";
import { opsRoutes, type DeepHealthResponse } from "@bcai/contracts";
import type { AppEnv } from "../../env.js";
import { bindRoute } from "../../bind.js";

const [getHealth, runDeepHealthCheck] = opsRoutes;
const app = new Hono<AppEnv>();

// Liveness: version and time only; no database, R2 or provider access (ADR-035).
bindRoute(app, getHealth, (c) => {
  const deps = c.get("deps");
  return c.json({ ok: true as const, version: c.env?.APP_VERSION ?? deps.version, time: deps.now().toISOString() });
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
