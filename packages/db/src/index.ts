// Owner: Leader (Ownership.md). Database access for the Worker: Neon serverless driver + Drizzle.
// The WebSocket Pool supports interactive transactions (spike S5), which recordEvent() and the
// decision and release paths need (Data.md §3.5: history written in the same transaction).
import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";

export * as schema from "./schema/index.js";
export { uuidv7 } from "./schema/_shared.js";

/** HTTP queries one request may send: each is a subrequest, and Workers Free allows 50. */
export const HTTP_QUERY_BUDGET = 40;

/**
 * One pool per request. DATABASE_URL is the Worker's secret (app_rw role, never migrator).
 * Call close() in ctx.waitUntil() when the request ends.
 */
export function createDb(databaseUrl: string, { http = false }: { http?: boolean } = {}) {
  // Only Neon answers SQL over HTTP; a local database keeps the WebSocket.
  if (http && new URL(databaseUrl).hostname.endsWith(".neon.tech")) neonConfig.poolQueryViaFetch = true;
  const pool = new Pool({ connectionString: databaseUrl });
  // The driver sends Pool.query() over HTTP, which costs far less Worker CPU than the WebSocket protocol, unless
  // the pool has a "connect" or "acquire" listener. Transactions use pool.connect() and stay on the WebSocket.
  if (!http) pool.on("connect", () => {});
  else {
    let sent = 0;
    const query = pool.query.bind(pool) as (...args: unknown[]) => unknown;
    pool.query = ((...args: unknown[]) => {
      if (++sent === HTTP_QUERY_BUDGET + 1) pool.on("acquire", () => {});
      return query(...args);
    }) as typeof pool.query;
  }
  // An idle client whose socket drops emits "error" on the pool; without a listener that is an uncaught
  // error in the Worker. The query in flight (if any) still rejects and is handled by its caller.
  pool.on("error", () => {});
  // Without `schema`: only the relational API (db.query, unused here) needs it, and preparing it costs about half a
  // millisecond of CPU on every request.
  return { db: drizzle({ client: pool }), close: () => pool.end() };
}
export type Db = ReturnType<typeof createDb>["db"];
