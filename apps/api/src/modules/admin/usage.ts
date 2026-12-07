import { AiUsageStatusResponseSchema, type AiUsageDay } from "@bcai/contracts";
import { createDb, schema, type Db } from "@bcai/db";
import { and, eq, inArray } from "drizzle-orm";
import type { Bindings } from "../../env.js";
import { ApiFailure } from "../../errors.js";

type Telemetry = Pick<AiUsageDay, "day" | "modelId" | "failuresByCode" | "avgLatencySeconds" | "p95LatencySeconds">;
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
  AI_DAILY_CAP?: string | number;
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

export async function readAiUsage(env: Bindings, now: Date, readTelemetry?: ReadAiTelemetry) {
  if (!env?.DATABASE_URL) throw new ApiFailure("INTERNAL");
  const { db, close } = createDb(env.DATABASE_URL);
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
      if (!metrics && (row?.calls || row?.failures)) {
        throw new ApiFailure("INTERNAL", "The scoring metrics for this day are still unavailable.");
      }
      return {
        day, provider, dailyCap, modelId: metrics?.modelId ?? configuredModel,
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
