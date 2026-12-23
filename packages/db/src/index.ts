// Owner: Leader (Ownership.md). Database access for the Worker: Neon serverless driver + Drizzle.
// The WebSocket Pool supports interactive transactions (spike S5), which recordEvent() and the
// decision and release paths need (Data.md §3.5: history written in the same transaction).
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema/index.js";

export * as schema from "./schema/index.js";
export { uuidv7 } from "./schema/_shared.js";

/**
 * One pool per request. DATABASE_URL is the Worker's secret (app_rw role, never migrator).
 * Call close() in ctx.waitUntil() when the request ends.
 */
export function createDb(databaseUrl: string, options: { max?: number } = {}) {
  const pool = new Pool({ connectionString: databaseUrl, ...options });
  // An idle client whose socket drops emits "error" on the pool; without a listener that is an uncaught
  // error in the Worker. The query in flight (if any) still rejects and is handled by its caller.
  pool.on("error", () => {});
  return { db: drizzle({ client: pool, schema }), close: () => pool.end() };
}
export type Db = ReturnType<typeof createDb>["db"];
