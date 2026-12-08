import { createDb } from "@bcai/db";
import type { Bindings } from "../../env.js";
export interface SqlExecutor {
  query<Row extends Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: Row[] }>;
}

export interface TransactionalStore extends SqlExecutor {
  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}

export async function withModuleDb<T>(env: Bindings, run: (db: TransactionalStore) => Promise<T>) {
  if (!env.DATABASE_URL) throw new Error("Missing database binding");
  const connection = createDb(env.DATABASE_URL);
  const pool = connection.db.$client;
  try {
    return await run({
      query: (sql, args) => pool.query(sql, args),
      async transaction<T>(work: (tx: SqlExecutor) => Promise<T>) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await work({ query: (sql, args) => client.query(sql, args) });
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
    });
  } finally {
    await connection.close();
  }
}
