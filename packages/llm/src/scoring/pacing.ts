// Owner: M2 (Ownership.md). Pacing and the daily call cap (FR-SCORE-11, AI-ML.md §6, Cybersecurity T16).
// The limiter state is global (all Worker instances), so it lives behind PacingStore: Postgres in production
// (`ai_usage_day` for the counts), memory in tests. It plugs into the job's beforeCall / afterCall.
import { LlmError } from "../provider.js";
import type { JobDeps } from "./job.js";

export interface PacingConfig {
  provider: string;
  /** `AI_DAILY_CALL_CAP`, initially 150. */
  dailyCap: number;
  /** At most this many model calls in flight. */
  maxConcurrent: number;
  /** `AI_MIN_INTERVAL_MS`, from spike S3. */
  minIntervalMs: number;
  /** Pause after repeated 429s. */
  pauseMs: number;
  /** How long one call may wait for a slot before giving up (transient). */
  maxWaitMs: number;
}

export const DEFAULT_PACING: Omit<PacingConfig, "provider"> = { dailyCap: 150, maxConcurrent: 2, minIntervalMs: 4_000, pauseMs: 60_000, maxWaitMs: 60_000 };

export type Acquire = { ok: true } | { ok: false; reason: "cap" } | { ok: false; reason: "busy"; waitMs: number };

export interface PacingStore {
  /**
   * Atomically: refuse with `cap` when today's calls reached the cap; `busy` when the slots are full, the minimum
   * interval has not passed or the limiter is paused; otherwise count the call, take a slot and return ok.
   */
  acquire(input: { provider: string; day: string; now: Date; dailyCap: number; maxConcurrent: number; minIntervalMs: number }): Promise<Acquire>;
  /** Frees the slot and adds tokens and failures to `ai_usage_day`; repeated 429s pause the limiter. */
  release(input: { provider: string; day: string; now: Date; inputTokens: number; outputTokens: number; failed: boolean; rateLimited: boolean; pauseMs: number }): Promise<void>;
  /** `ai_usage_day.calls` for the day. */
  callsToday(provider: string, day: string): Promise<number>;
}

export const QUOTA_MESSAGE = "daily AI quota reached";

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** beforeCall / afterCall hooks for runScoringJob. */
export function createLimiter(
  config: PacingConfig,
  deps: { store: PacingStore; now?: () => Date; sleep?: (ms: number) => Promise<void> },
): Pick<JobDeps, "beforeCall" | "afterCall" | "quotaReached"> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return {
    async quotaReached() {
      return (await deps.store.callsToday(config.provider, dayOf(now()))) >= config.dailyCap;
    },
    async beforeCall() {
      const started = now().getTime();
      for (;;) {
        const t = now();
        const r = await deps.store.acquire({ provider: config.provider, day: dayOf(t), now: t, dailyCap: config.dailyCap, maxConcurrent: config.maxConcurrent, minIntervalMs: config.minIntervalMs });
        if (r.ok) return;
        // The cap is not transient: nothing keeps calling until the next day.
        if (r.reason === "cap") throw new LlmError("quota_reached", QUOTA_MESSAGE, { transient: false });
        if (now().getTime() - started + r.waitMs > config.maxWaitMs) throw new LlmError("rate_limited", "AI pacing: no free slot", { transient: true, retryAfterMs: r.waitMs });
        await sleep(r.waitMs);
      }
    },
    async afterCall(_run, outcome) {
      const t = now();
      await deps.store.release({
        provider: config.provider,
        day: dayOf(t),
        now: t,
        inputTokens: outcome.inputTokens,
        outputTokens: outcome.outputTokens,
        failed: !outcome.ok,
        rateLimited: outcome.error?.code === "rate_limited",
        pauseMs: config.pauseMs,
      });
    },
  };
}

/** In-memory PacingStore with the same rules as the database one. For tests and local runs. */
export function createMemoryPacingStore() {
  const usage = new Map<string, { calls: number; inputTokens: number; outputTokens: number; failures: number }>();
  let inFlight = 0;
  let lastCallAt = -Infinity;
  let pausedUntil = -Infinity;
  let consecutive429 = 0;
  const row = (provider: string, day: string) => {
    const k = `${day}|${provider}`;
    if (!usage.has(k)) usage.set(k, { calls: 0, inputTokens: 0, outputTokens: 0, failures: 0 });
    return usage.get(k)!;
  };
  const store: PacingStore & { usage: typeof usage; setCalls(provider: string, day: string, calls: number): void; readonly inFlight: number } = {
    usage,
    get inFlight() {
      return inFlight;
    },
    setCalls(provider, day, calls) {
      row(provider, day).calls = calls;
    },
    async acquire({ provider, day, now, dailyCap, maxConcurrent, minIntervalMs }) {
      const u = row(provider, day);
      if (u.calls >= dailyCap) return { ok: false, reason: "cap" };
      const t = now.getTime();
      const wait = Math.max(pausedUntil - t, lastCallAt + minIntervalMs - t, inFlight >= maxConcurrent ? 50 : 0);
      if (wait > 0) return { ok: false, reason: "busy", waitMs: wait };
      u.calls++;
      inFlight++;
      lastCallAt = t;
      return { ok: true };
    },
    async callsToday(provider, day) {
      return row(provider, day).calls;
    },
    async release({ provider, day, now, inputTokens, outputTokens, failed, rateLimited, pauseMs }) {
      const u = row(provider, day);
      inFlight = Math.max(0, inFlight - 1);
      u.inputTokens += inputTokens;
      u.outputTokens += outputTokens;
      if (failed) u.failures++;
      consecutive429 = rateLimited ? consecutive429 + 1 : 0;
      if (consecutive429 >= 2) pausedUntil = now.getTime() + pauseMs;
    },
  };
  return store;
}
