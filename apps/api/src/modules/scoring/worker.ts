// Owner: M2 (Ownership.md); first written by the Leader at integration. The Worker's side of scoring: the queue
// consumer for `score` and `watchdog` messages and the hourly sweep (FR-SCORE-08, FR-SCORE-09). The job logic
// lives in @bcai/llm; this file opens the database and R2 for it.
import { createDb } from "@bcai/db";
import { handleScoringMessage, runSweep, type MessageOutcome, type ScoringMessage, type ScoringQueue } from "@bcai/llm";
import type { Bindings } from "../../env.js";
import { SYSTEM_ACTOR } from "../history/record.js";
import { createPgScoringStore, type ScoringBucket } from "./store.js";
import { createWorkerLlmProvider } from "./worker-llm.js";

/** A scoring message, or undefined when the body belongs to another consumer (guideline work). */
export function readScoringMessage(body: unknown): ScoringMessage | undefined {
  if (!body || typeof body !== "object") return undefined;
  const { kind, versionId } = body as Record<string, unknown>;
  if ((kind === "score" || kind === "watchdog") && typeof versionId === "string") return { kind, versionId };
  return undefined;
}

function bucketOf(env: Bindings): ScoringBucket {
  if (!env.BUCKET) throw new Error("BUCKET is not bound");
  return env.BUCKET as unknown as ScoringBucket;
}

async function withScoringStore<T>(env: Bindings, run: (deps: { store: ReturnType<typeof createPgScoringStore>; db: ReturnType<typeof createDb>["db"] }) => Promise<T>) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = createDb(env.DATABASE_URL);
  try {
    const store = createPgScoringStore({ db, bucket: bucketOf(env), actor: SYSTEM_ACTOR, requestId: crypto.randomUUID() });
    return await run({ store, db });
  } finally {
    await close();
  }
}

export function consumeScoringMessage(env: Bindings, message: ScoringMessage): Promise<MessageOutcome> {
  return withScoringStore(env, ({ store, db }) =>
    handleScoringMessage(message, { store, provider: createWorkerLlmProvider(env, db, "scoring") }));
}

export function sweepScoring(env: Bindings) {
  const queue = env.WORK as ScoringQueue | undefined;
  if (!queue) return Promise.resolve({ resent: [], timedOut: [] });
  return withScoringStore(env, ({ store, db }) => runSweep({ store, provider: createWorkerLlmProvider(env, db, "scoring"), queue }));
}
