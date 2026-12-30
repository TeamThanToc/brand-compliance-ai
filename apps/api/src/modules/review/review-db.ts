import { requestDb } from "../../request-db.js";
import { type Db } from "@bcai/db";
import type { Bindings } from "../../env.js";

export type ReviewTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function withReviewDb<T>(env: Bindings, callback: (db: Db) => Promise<T>): Promise<T> {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = requestDb(env);
  try {
    return await callback(db);
  } finally {
    await close();
  }
}

export const toIsoUtc = (value: string): string => new Date(value).toISOString();
