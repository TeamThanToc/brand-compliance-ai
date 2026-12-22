import { requestDb } from "../../request-db.js";
import { AiUsageStatusResponseSchema, type AiUsageDay, type RunErrorCode } from "@bcai/contracts";
import { schema, type Db } from "@bcai/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Bindings } from "../../env.js";
import { ApiFailure } from "../../errors.js";

type Telemetry = Pick<AiUsageDay, "day" | "failuresByCode" | "avgLatencySeconds" | "p95LatencySeconds"> & { modelId?: string };
export type ReadAiTelemetry = (db: Db, provider: string, days: readonly string[]) => Promise<readonly Telemetry[]>;

export function summarizeUsage(today: AiUsageDay, history: readonly AiUsageDay[]) {
  return AiUsageStatusResponseSchema.parse({
    today,
    quotaReached: today.calls >= today.dailyCap,
    last7Days: [today, ...history.filter((day) => day.day !== today.day)].slice(0, 7),
  });
}

function sevenDays(now: Date) {
  return Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(now);
    date.setUTCDate(date.getUTCDate() - offset);
    return date.toISOString().slice(0, 10);
  });
}

interface UsageBindings extends Bindings {
  LLM_PROVIDER?: string;
  LLM_MODEL?: string;
  AI_DAILY_CAP?: string;
  AI_DAILY_CALL_CAP?: string | number;
}

export function aiUsageWindow(env: UsageBindings, now: Date) {
  const limit = Number(env.AI_DAILY_CAP ?? env.AI_DAILY_CALL_CAP ?? 150);
  return {
    days: sevenDays(now),
    provider: env.LLM_PROVIDER?.trim() || "gemini",
    configuredModel: env.LLM_MODEL?.trim() || "Unconfigured",
    dailyCap: Number.isSafeInteger(limit) && limit > 0 ? limit : 150,
  };
}

export async function readPgAiTelemetry(db: Db, _provider: string, days: readonly string[]): Promise<readonly Telemetry[]> {
  if (days.length === 0) return [];
  const minDay = days.reduce((a, b) => (a < b ? a : b));
  const [latencyRows, failureRows, modelRows] = await Promise.all([
    db.execute<{ day: string; avg_s: number | string | null; p95_s: number | string | null }>(sql`
      SELECT to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') AS day,
             AVG(EXTRACT(EPOCH FROM (settled_at - created_at))) AS avg_s,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (settled_at - created_at))) AS p95_s
      FROM check_run
      WHERE status IN ('succeeded', 'failed') AND settled_at IS NOT NULL AND created_at >= ${minDay}::date
      GROUP BY 1
    `),
    db.execute<{ day: string; error_code: RunErrorCode; n: number | string }>(sql`
      SELECT to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') AS day,
             error_code,
             COUNT(*)::int AS n
      FROM check_run
      WHERE status = 'failed' AND error_code IS NOT NULL AND created_at >= ${minDay}::date
      GROUP BY 1, 2
    `),
    db.execute<{ day: string; model_id: string }>(sql`
      SELECT DISTINCT ON (to_char(created_at at time zone 'UTC', 'YYYY-MM-DD'))
             to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') AS day,
             model_id
      FROM check_result
      WHERE created_at >= ${minDay}::date
      ORDER BY 1, created_at DESC
    `),
  ]);

  const byDay = new Map<string, Telemetry>();
  const ensure = (day: string): Telemetry => {
    let entry = byDay.get(day);
    if (!entry) {
      entry = { day, modelId: "", failuresByCode: {}, avgLatencySeconds: 0, p95LatencySeconds: 0 };
      byDay.set(day, entry);
    }
    return entry;
  };
  for (const r of latencyRows.rows) {
    const e = ensure(r.day);
    e.avgLatencySeconds = Math.max(0, Number(r.avg_s ?? 0));
    e.p95LatencySeconds = Math.max(0, Number(r.p95_s ?? 0));
  }
  for (const r of failureRows.rows) {
    const e = ensure(r.day);
    e.failuresByCode[r.error_code] = Number(r.n ?? 0);
  }
  for (const r of modelRows.rows) {
    const e = ensure(r.day);
    e.modelId = r.model_id;
  }
  return [...byDay.values()];
}

export async function readAiUsage(env: Bindings, now: Date, readTelemetry?: ReadAiTelemetry) {
  if (!env?.DATABASE_URL) throw new ApiFailure("INTERNAL");
  const { db, close } = requestDb(env);
  const { days, provider, configuredModel, dailyCap } = aiUsageWindow(env, now);
  try {
    const totals = await db.select().from(schema.aiUsageDay)
      .where(and(eq(schema.aiUsageDay.provider, provider), inArray(schema.aiUsageDay.day, days)));
    const telemetry = await readTelemetry?.(db, provider, days) ?? [];
    const byDay = new Map(totals.map((row) => [row.day, row]));
    const metricsByDay = new Map(telemetry.map((row) => [row.day, row]));
    const summary = days.map((day): AiUsageDay => {
      const row = byDay.get(day);
      const metrics = metricsByDay.get(day);
      return {
        day, provider, dailyCap, modelId: metrics?.modelId || configuredModel,
        calls: row?.calls ?? 0,
        failures: row?.failures ?? 0,
        inputTokens: row?.inputTokens ?? 0,
        outputTokens: row?.outputTokens ?? 0,
        failuresByCode: metrics?.failuresByCode ?? {},
        avgLatencySeconds: metrics?.avgLatencySeconds ?? 0,
        p95LatencySeconds: metrics?.p95LatencySeconds ?? 0,
      };
    });
    const [today, ...history] = summary;
    if (!today) throw new ApiFailure("INTERNAL");
    return summarizeUsage(today, history);
  } finally {
    await close();
  }
}
