import { createDb } from "@bcai/db";
import type { Bindings } from "./env.js";

type Connection = ReturnType<typeof createDb>;
const scope = Symbol("requestDb");
type Scoped = Bindings & { [scope]?: () => Connection };
// Each new connection costs CPU and Workers Free allows 10 ms per request; a version read used to open nine.
// Not 1: code inside a transaction that reads through the pool would then wait forever.
const REQUEST_CONNECTIONS = 3;

// Never store a pool on the runtime's shared bindings. The fetch boundary owns
// cleanup. Queues, scheduled jobs and standalone callers keep their own lifetime.
export async function withRequestDb<T>(
  env: Bindings, handler: (env: Bindings) => Promise<T> | T, factory = createDb,
): Promise<T> {
  let connection: Connection | undefined;
  const scoped: Scoped = { ...env, [scope]: () => {
    if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    return connection ??= factory(env.DATABASE_URL, { max: REQUEST_CONNECTIONS });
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
