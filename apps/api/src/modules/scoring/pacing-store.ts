// Owner: M2 (Ownership.md). Postgres-backed PacingStore over `ai_usage_day` + `verification` (FR-SCORE-11, FR-OPS-03).
import { schema, uuidv7, type Db } from "@bcai/db";
import { DEFAULT_PACING, type PacingConfig, type PacingStore } from "@bcai/llm";
import { eq, sql } from "drizzle-orm";
import type { Bindings } from "../../env.js";

interface PacingState {
  slots: number[];
  lastCallAt: number;
  pausedUntil: number;
  consecutive429: number;
}

const EMPTY_STATE: PacingState = { slots: [], lastCallAt: 0, pausedUntil: 0, consecutive429: 0 };

function parsePositive(value: string | undefined, fallback: number, allowZero = false): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return (allowZero ? n >= 0 : n > 0) ? Math.floor(n) : fallback;
}

export function pacingConfigOf(env: Bindings): PacingConfig & { slotTtlMs: number } {
  const timeoutMs = parsePositive(env.AI_TIMEOUT_S, 90) * 1000;
  return {
    provider: env.LLM_PROVIDER?.trim() || "gemini",
    dailyCap: parsePositive(env.AI_DAILY_CAP, DEFAULT_PACING.dailyCap),
    maxConcurrent: parsePositive(env.AI_CONCURRENCY, DEFAULT_PACING.maxConcurrent),
    minIntervalMs: parsePositive(env.AI_MIN_INTERVAL_MS, DEFAULT_PACING.minIntervalMs, true),
    pauseMs: DEFAULT_PACING.pauseMs,
    maxWaitMs: DEFAULT_PACING.maxWaitMs,
    slotTtlMs: timeoutMs + 30_000,
  };
}

function parseState(raw: string | undefined): PacingState {
  if (!raw) return { ...EMPTY_STATE, slots: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<PacingState>;
    return {
      slots: Array.isArray(parsed.slots) ? parsed.slots.filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : [],
      lastCallAt: typeof parsed.lastCallAt === "number" && Number.isFinite(parsed.lastCallAt) ? parsed.lastCallAt : 0,
      pausedUntil: typeof parsed.pausedUntil === "number" && Number.isFinite(parsed.pausedUntil) ? parsed.pausedUntil : 0,
      consecutive429: typeof parsed.consecutive429 === "number" && Number.isFinite(parsed.consecutive429) ? parsed.consecutive429 : 0,
    };
  } catch {
    return { ...EMPTY_STATE, slots: [] };
  }
}

export function createPgPacingStore(db: Db, slotTtlMs = 120_000): PacingStore {
  const lockKey = (provider: string) => `bcai-ai-pacing/${provider}`;
  const rowKey = (provider: string) => `ai-pacing/${provider}`;

  async function saveState(tx: Parameters<Parameters<Db["transaction"]>[0]>[0], provider: string, state: PacingState, now: Date) {
    const identifier = rowKey(provider);
    const expiresAt = new Date(now.getTime() + 86_400_000).toISOString();
    const value = JSON.stringify(state);
    const [existing] = await tx.select({ id: schema.verification.id }).from(schema.verification)
      .where(eq(schema.verification.identifier, identifier)).limit(1);
    if (existing) {
      await tx.update(schema.verification).set({ value, expiresAt, updatedAt: now.toISOString() }).where(eq(schema.verification.id, existing.id));
    } else {
      await tx.insert(schema.verification).values({ id: uuidv7(), identifier, value, expiresAt, createdAt: now.toISOString(), updatedAt: now.toISOString() });
    }
  }

  return {
    async callsToday(provider, day) {
      const [row] = await db.select({ calls: schema.aiUsageDay.calls }).from(schema.aiUsageDay)
        .where(sql`${schema.aiUsageDay.day} = ${day} AND ${schema.aiUsageDay.provider} = ${provider}`);
      return row?.calls ?? 0;
    },

    async acquire({ provider, day, now, dailyCap, maxConcurrent, minIntervalMs }) {
      return db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey(provider)}, 0))`);
        const [usage] = await tx.select({ calls: schema.aiUsageDay.calls }).from(schema.aiUsageDay)
          .where(sql`${schema.aiUsageDay.day} = ${day} AND ${schema.aiUsageDay.provider} = ${provider}`);
        if ((usage?.calls ?? 0) >= dailyCap) return { ok: false, reason: "cap" } as const;

        const [coord] = await tx.select({ value: schema.verification.value }).from(schema.verification)
          .where(eq(schema.verification.identifier, rowKey(provider))).limit(1);
        const state = parseState(coord?.value);
        const t = now.getTime();
        // Purge expired slots from crashed Workers so concurrency never leaks permanently.
        const active = state.slots.filter((exp) => exp > t);
        const waitMs = Math.max(
          state.pausedUntil - t,
          state.lastCallAt + minIntervalMs - t,
          active.length >= maxConcurrent ? 250 : 0,
        );
        if (waitMs > 0) return { ok: false, reason: "busy", waitMs } as const;

        await tx.insert(schema.aiUsageDay).values({ day, provider, calls: 1, inputTokens: 0, outputTokens: 0, failures: 0 })
          .onConflictDoUpdate({
            target: [schema.aiUsageDay.day, schema.aiUsageDay.provider],
            set: { calls: sql`${schema.aiUsageDay.calls} + 1` },
          });

        active.push(t + slotTtlMs);
        await saveState(tx, provider, { ...state, slots: active, lastCallAt: t }, now);
        return { ok: true } as const;
      });
    },

    async release({ provider, day, now, inputTokens, outputTokens, failed, rateLimited, pauseMs }) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey(provider)}, 0))`);
        await tx.insert(schema.aiUsageDay).values({
          day, provider, calls: 0, inputTokens, outputTokens, failures: failed ? 1 : 0,
        }).onConflictDoUpdate({
          target: [schema.aiUsageDay.day, schema.aiUsageDay.provider],
          set: {
            inputTokens: sql`${schema.aiUsageDay.inputTokens} + ${inputTokens}`,
            outputTokens: sql`${schema.aiUsageDay.outputTokens} + ${outputTokens}`,
            failures: sql`${schema.aiUsageDay.failures} + ${failed ? 1 : 0}`,
          },
        });

        const [coord] = await tx.select({ value: schema.verification.value }).from(schema.verification)
          .where(eq(schema.verification.identifier, rowKey(provider))).limit(1);
        const state = parseState(coord?.value);
        const t = now.getTime();
        const active = state.slots.filter((exp) => exp > t).sort((a, b) => a - b);
        active.shift();
        const consecutive429 = rateLimited ? state.consecutive429 + 1 : 0;
        const pausedUntil = consecutive429 >= 2 ? t + pauseMs : state.pausedUntil;
        await saveState(tx, provider, { ...state, slots: active, consecutive429, pausedUntil }, now);
      });
    },
  };
}
