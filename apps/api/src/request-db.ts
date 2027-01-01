// Owner: Leader (Ownership.md). One database connection per API request, shared by the session check, the feature
// flag and the handler. Its single queries go over HTTP (packages/db), which keeps the Worker's CPU time down.
import { createDb } from "@bcai/db";
import type { Bindings } from "./env.js";

type Connection = ReturnType<typeof createDb>;
const scope = Symbol("requestDb");
type Scoped = Bindings & { [scope]?: () => Connection };

// Never store a pool on the runtime's shared bindings. The fetch boundary owns
// cleanup. Queues, scheduled jobs and standalone callers keep their own lifetime.
export async function withRequestDb<T>(
  env: Bindings, handler: (env: Bindings) => Promise<T> | T, factory = createDb,
): Promise<T> {
  let connection: Connection | undefined;
  const scoped: Scoped = { ...env, [scope]: () => {
    if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    return connection ??= factory(env.DATABASE_URL, { http: true });
  } };
  try {
    return await handler(scoped);
  } finally {
    await connection?.close();
  }
}

export function requestDb(env: Scoped): Connection {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const getConnection = env[scope];
  if (!getConnection) return createDb(env.DATABASE_URL);
  return { db: getConnection().db, close: async () => {} };
}

/** The bindings for `waitUntil` work, which outlives the request and so must open and close its own connection. */
export function afterRequest(env: Bindings): Bindings {
  const own: Scoped = { ...env };
  delete own[scope];
  return own;
}
