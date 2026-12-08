// Owner: Leader (Ownership.md) for the shell; each slot owns its src/modules/<module>/ folder.
// Worker entry (Architecture.md §4). Module routes live in src/modules/<module>/routes.ts and are
// registered through the generated src/modules.gen.ts: add the folder, run `pnpm gen`.
// Queue consumers and the hourly sweep are M2's (FR-SCORE-08, FR-SCORE-09): they replace the two
// placeholders at the end of this file.
import { eq, sql } from "drizzle-orm";
import { createDb, schema } from "@bcai/db";
import { createApp } from "./app.js";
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
  // Until M6 wires Better Auth (FR-AUTH-01, #26), nobody is signed in: every non-public route answers FORBIDDEN.
  resolveSession: async () => null,
  probes: {
    database: (env) => withDb(env, async (db) => void (await db.execute(sql`select 1`))),
    r2: async (env) => {
      if (!env.BUCKET) throw new Error("BUCKET is not bound");
      await env.BUCKET.head("health-probe");
    },
    // M2 replaces this with a call through LlmProvider (FR-SCORE-02, #8).
    llmProvider: async () => {
      throw new Error("LlmProvider is not wired yet");
    },
  },
  flags: {
    // Feature flags come from the feature_flag table (Data.md §3.6); a missing row means off.
    isEnabled: (key, env) =>
      withDb(env, async (db) => {
        const rows = await db.select({ enabled: schema.featureFlag.enabled }).from(schema.featureFlag).where(eq(schema.featureFlag.key, key));
        return rows[0]?.enabled ?? false;
      }),
  },
  logSink: (line) => console.log(JSON.stringify(line)),
  newRequestId: () => crypto.randomUUID(),
};

const app = createApp(deps);

export default {
  fetch: app.fetch,

  // Placeholder until M2's consumer lands. The database is the source of truth and the hourly
  // sweep re-sends lost work (Architecture.md §7), so acknowledging here loses nothing for good.
  async queue(batch: { messages: readonly { ack(): void }[] }) {
    deps.logSink({ level: "info", event: "queue_placeholder", count: batch.messages.length });
    for (const m of batch.messages) m.ack();
  },

  // Placeholder for the hourly backstop sweep (FR-SCORE-09).
  async scheduled() {
    deps.logSink({ level: "info", event: "sweep_placeholder" });
  },
};
