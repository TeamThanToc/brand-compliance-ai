// Owner: Leader (Ownership.md) for the shell; each slot owns its src/modules/<module>/ folder.
// Worker entry (Architecture.md §4). Module routes live in src/modules/<module>/routes.ts and are
// registered through the generated src/modules.gen.ts: add the folder, run `pnpm gen`.
// Queue consumers and the hourly sweep are added by M2 (FR-SCORE-09) next to `fetch` below.
import { eq, sql } from "drizzle-orm";
import { createDb, schema } from "@bcai/db";
import { createApp } from "./app.js";
import { consumeGuidelineWork, readGuidelineWork, requeueGuidelineWork } from "./modules/rules/work.js";
import { createWorkerLlmProvider } from "./modules/scoring/worker-llm.js";
import { consumeScoringMessage, readScoringMessage, sweepScoring } from "./modules/scoring/worker.js";
import { consumeNotificationMessage, readNotificationMessage } from "./modules/notifications/worker.js";
import { createLlmProvider } from "@bcai/llm";
import { authProvider, resolveAuthSession } from "./modules/auth/provider.js";
import { campaignAssets } from "./campaign-assets.js";
import { roleHistory } from "./role-history.js";
import { kvBucket } from "./kv-bucket.js";
import { readPgAiTelemetry } from "./modules/admin/usage.js";
import type { AppDeps, Bindings } from "./env.js";

async function withDb<T>(env: Bindings, run: (db: ReturnType<typeof createDb>["db"]) => Promise<T>): Promise<T> {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = createDb(env.DATABASE_URL);
  try {
    return await run(db);
  } finally {
    await close();
  }
}

const deps: AppDeps = {
  version: "dev",
  now: () => new Date(),
  resolveSession: resolveAuthSession,
  authProvider,
  campaignAssets,
  roleHistory,
  readAiTelemetry: readPgAiTelemetry,
  probes: {
    database: (env) => withDb(env, async (db) => void (await db.execute(sql`select 1`))),
    r2: async (env) => {
      if (!env.BUCKET) throw new Error("BUCKET is not bound");
      await env.BUCKET.head("health-probe");
    },
    // Builds the configured provider (fails when LLM_MODEL or the key is missing). It makes no model call, so the
    // probe never spends the daily AI quota (FR-SCORE-11).
    llmProvider: async (env) => ({ provider: createLlmProvider(env).name }),
  },
  flags: {
    // Feature flags come from the feature_flag table (Data.md §3.6); a missing row means off.
    isEnabled: (key, env) =>
      withDb(env, async (db) => {
        const rows = await db.select({ enabled: schema.featureFlag.enabled }).from(schema.featureFlag).where(eq(schema.featureFlag.key, key));
        return rows[0]?.enabled ?? false;
      }),
    listAll: (env) =>
      withDb(env, async (db) => {
        const rows = await db.select({ key: schema.featureFlag.key, enabled: schema.featureFlag.enabled }).from(schema.featureFlag);
        return Object.fromEntries(rows.map((r) => [r.key, r.enabled]));
      }),
  },
  logSink: (line) => console.log(JSON.stringify(line)),
  newRequestId: () => crypto.randomUUID(),
};

const app = createApp(deps);

interface WorkMessage {
  body: unknown;
  attempts: number;
  ack(): void;
  retry(options: { delaySeconds: number }): void;
}

/** Files live in Workers KV (ADR-064): `env.BUCKET` is the KV store unless an R2 bucket is bound. */
function withFiles(env: Bindings): Bindings {
  if (env.BUCKET || !env.FILES) return env;
  const log = (event: string, fields: Record<string, unknown>) => deps.logSink({ level: "error", event, ...fields });
  return { ...env, BUCKET: kvBucket(env.FILES, undefined, { log }) };
}

export default {
  fetch: (request: Request, env: Bindings, ctx: unknown) => app.fetch(request, withFiles(env), ctx as never),

  async queue(batch: { messages: readonly WorkMessage[] }, rawEnv: Bindings) {
    const env = withFiles(rawEnv);
    for (const message of batch.messages) {
      const scoring = readScoringMessage(message.body);
      if (scoring) {
        const outcome = await consumeScoringMessage(env, scoring);
        if (outcome.ack) message.ack();
        else message.retry({ delaySeconds: outcome.retryDelaySeconds });
        continue;
      }
      const notif = readNotificationMessage(message.body);
      if (notif) {
        const result = await consumeNotificationMessage(env, notif);
        if (result.ack) message.ack();
        else message.retry({ delaySeconds: result.retryDelaySeconds });
        continue;
      }
      const guideline = readGuidelineWork(message.body);
      if (!guideline) {
        // M2 attaches the scoring handler to this shared queue.
        deps.logSink({ level: "info", event: "queue_unhandled" });
        message.retry({ delaySeconds: 60 });
        continue;
      }
      const result = await consumeGuidelineWork(env, guideline, message.attempts, (db) =>
        createWorkerLlmProvider(env, db, "guideline"));
      if (result.ack) message.ack();
      else message.retry({ delaySeconds: result.retryDelaySeconds });
    }
  },

  async scheduled(_controller: unknown, rawEnv: Bindings) {
    const env = withFiles(rawEnv);
    if (await deps.flags.isEnabled("rules.enabled", env)) await requeueGuidelineWork(env);
    // Hourly backstop for scoring: one query when nothing is in `scoring` (FR-SCORE-09, ADR-035).
    await sweepScoring(env);
  },
};
