// Owner: Leader (Ownership.md). Sanity rules every route file must keep; runs on every PR.
import { describe, expect, it } from "vitest";
import { allRoutes, type RouteDef } from "../src/index.js";

const routes = allRoutes as readonly RouteDef[];
const SLOT_OF_FR: Record<string, string> = {
  ASSET: "M1",
  SCORE: "M2",
  REVIEW: "M3",
  REL: "M4",
  HIST: "M4",
  CAMP: "M5",
  ROLE: "M5",
  NOTIF: "M5",
  AUTH: "M6",
  RULE: "M6",
};

describe("route table", () => {
  it("has unique operation ids", () => {
    const ids = routes.map((r) => r.operationId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has unique method and path pairs", () => {
    const keys = routes.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("declares a params schema with exactly the path's parameters", () => {
    for (const r of routes) {
      const inPath = [...r.path.matchAll(/:(\w+)/g)].map((m) => m[1]).sort();
      const declared = Object.keys(r.params?.shape ?? {}).sort();
      expect(declared, `${r.operationId} ${r.path}`).toEqual(inPath);
    }
  });

  it("names at least one FR and only well-formed codes", () => {
    for (const r of routes) {
      expect(r.fr.length, r.operationId).toBeGreaterThan(0);
      for (const fr of r.fr) expect(fr, r.operationId).toMatch(/^FR-[A-Z]+-\d{2}$/);
    }
  });

  it("is owned by the slot that owns its first FR (ADR-057)", () => {
    for (const r of routes) {
      const group = r.fr[0]!.split("-")[1]!;
      const expected = group === "OPS" ? (r.fr[0] === "FR-OPS-03" ? "M6" : "Leader") : SLOT_OF_FR[group];
      expect(r.owner, `${r.operationId} (${r.fr[0]})`).toBe(expected);
    }
  });

  it("gives 204 responses no body and other responses a schema or a file type", () => {
    for (const r of routes) {
      if (r.success.status === 204) expect(r.success.schema, r.operationId).toBeNull();
      else expect(r.success.schema !== null || r.success.contentType !== undefined, r.operationId).toBe(true);
    }
  });

  it("puts every path under /api", () => {
    for (const r of routes) expect(r.path.startsWith("/api/"), r.operationId).toBe(true);
  });
});
