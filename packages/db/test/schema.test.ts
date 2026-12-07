// Owner: Leader (Ownership.md). Structural checks on the Drizzle schema (Data.md); module rules are tested by their slots.
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "../src/schema/index.js";
import { uuidv7 } from "../src/schema/_shared.js";

const tables: PgTable[] = (Object.values(schema) as unknown[]).filter((v): v is PgTable => is(v, PgTable));

describe("database schema", () => {
  it("exports every table of the first migration", () => {
    expect(tables.length).toBe(27);
  });

  it("gives every table a primary key", () => {
    const missing = tables
      .map((t) => getTableConfig(t))
      .filter((c) => !c.columns.some((col) => col.primary) && c.primaryKeys.length === 0)
      .map((c) => c.name);
    expect(missing).toEqual([]);
  });

  it("names tables and columns in snake_case", () => {
    const bad: string[] = [];
    for (const t of tables) {
      const c = getTableConfig(t);
      if (!/^[a-z][a-z0-9_]*$/.test(c.name)) bad.push(c.name);
      for (const col of c.columns) if (!/^[a-z][a-z0-9_]*$/.test(col.name)) bad.push(`${c.name}.${col.name}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("uuidv7", () => {
  it("returns a version 7, RFC 4122 variant UUID", () => {
    expect(uuidv7()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("starts with the current time, so ids sort by creation time", () => {
    const before = Date.now();
    const ms = parseInt(uuidv7().replace(/-/g, "").slice(0, 12), 16);
    expect(ms).toBeGreaterThanOrEqual(before);
    expect(ms).toBeLessThanOrEqual(Date.now());
  });
});
