import { Hono } from "hono";
import { expect, it } from "vitest";
import type { AiUsageDay } from "@bcai/contracts";
import type { Db } from "@bcai/db";
import type { AppDeps, AppEnv } from "../../env.js";
import { createAdminRoutes } from "./routes.js";
import { aiUsageWindow, readPgAiTelemetry, summarizeUsage } from "./usage.js";

it("AC-OPS-03.1 exposes 40 of 150 calls and both failure codes to an org admin", async () => {
  const today: AiUsageDay = {
    day: "2026-12-07", provider: "gemini", modelId: "example-model", calls: 40, dailyCap: 150,
    inputTokens: 1200, outputTokens: 240, failures: 2, failuresByCode: { timeout: 1, provider_error: 1 },
    avgLatencySeconds: 12, p95LatencySeconds: 24,
  };
  const app = new Hono<AppEnv>();
  const deps: AppDeps = {
    version: "test", now: () => new Date("2026-12-07T10:00:00Z"),
    resolveSession: async () => null,
    probes: { database: async () => undefined, r2: async () => undefined, llmProvider: async () => ({}) },
    flags: { isEnabled: async (flag) => flag === "admin.enabled" }, logSink: () => undefined, newRequestId: () => "request-1",
  };
  app.use("*", async (c, next) => {
    c.set("deps", deps);
    c.set("session", { userId: "example-org-admin", orgRole: "org_admin" });
    await next();
  });
  app.route("/", createAdminRoutes(async () => summarizeUsage(today, [])));

  const response = await app.request("/api/admin/ai-usage");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ today, quotaReached: false, last7Days: [today] });
});

it("AC-OPS-03.1 uses the configured model and the UTC days stored by scoring", () => {
  const env = { LLM_PROVIDER: "gemini", LLM_MODEL: "configured-example", AI_DAILY_CAP: "99" };
  expect(aiUsageWindow(env, new Date("2026-12-07T23:59:59Z"))).toEqual({
    provider: "gemini", configuredModel: "configured-example", dailyCap: 99,
    days: ["2026-12-07", "2026-12-06", "2026-12-05", "2026-12-04", "2026-12-03", "2026-12-02", "2026-12-01"],
  });
});

it("AC-OPS-03.1 readPgAiTelemetry aggregates latencies, failure codes and latest model id per day", async () => {
  let q = 0;
  const db = {
    async execute() {
      q++;
      if (q === 1) return { rows: [{ day: "2026-12-07", avg_s: "11.5", p95_s: "22.2" }] };
      if (q === 2) return { rows: [{ day: "2026-12-07", error_code: "timeout", n: 2 }] };
      return { rows: [{ day: "2026-12-07", model_id: "gemini-3.5-flash-lite" }] };
    },
  } as unknown as Db;
  const telemetry = await readPgAiTelemetry(db, "gemini", ["2026-12-07"]);
  expect(telemetry).toEqual([
    { day: "2026-12-07", modelId: "gemini-3.5-flash-lite", failuresByCode: { timeout: 2 }, avgLatencySeconds: 11.5, p95LatencySeconds: 22.2 },
  ]);
});
