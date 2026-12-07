// Owner: Leader (Ownership.md). Column helpers shared by every table file (Data.md §3 conventions).
import { sql, type SQL } from "drizzle-orm";
import { timestamp, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";

/** UUID v7 (time-ordered) generated in the app, so it works on any Postgres version. */
export function uuidv7(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let ms = Date.now();
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms & 0xff;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const id = () => uuid("id").primaryKey().$defaultFn(uuidv7);
export const at = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });
export const createdAt = () => at("created_at").notNull().defaultNow();

/** Turns a Zod enum's options into the tuple drizzle's `text(..., { enum })` expects. */
export const values = <T extends string>(options: readonly T[]) => options as unknown as [T, ...T[]];

/** CHECK (column IN (...)) for enums stored as text (Data.md §3). Values are constants from @bcai/contracts. */
export const oneOf = (column: AnyPgColumn, options: readonly string[]): SQL =>
  sql`${column} in (${sql.raw(options.map((v) => `'${v.replace(/'/g, "''")}'`).join(", "))})`;

/** CHECK that every element of a text[] column is one of the options. */
export const allOf = (column: AnyPgColumn, options: readonly string[]): SQL =>
  sql`${column} <@ array[${sql.raw(options.map((v) => `'${v.replace(/'/g, "''")}'`).join(", "))}]::text[]`;
