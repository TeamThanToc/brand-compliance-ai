import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps, Bindings, Session } from "../../env.js";

const fixture = vi.hoisted(() => ({
  userId: "f875ca99-36ba-465f-9011-cd9fc91706ad",
  secondId: "7800060c-a2bd-4a47-8b6a-a5bafec21b7b",
  versionId: "38371810-1624-4e1a-928e-ec33e3b84701",
  assetId: "45393696-9f1c-45c5-aac0-caf1e0a8b7bc",
  campaignId: "9557ebfb-35ef-4585-9be8-a2d291cacf30",
  r2Key: "asset/private-fixture",
  roles: new Set<string>(),
}));

vi.mock("@bcai/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@bcai/db")>();
  return {
    ...actual,
    createDb(url: string) {
      const select = () => ({
        from(table: unknown) {
          const query = {
            innerJoin: () => query,
            where() {
              if (table === actual.schema.assetVersion) return Promise.resolve([{
                id: fixture.versionId, assetId: fixture.assetId, r2Key: fixture.r2Key,
                mime: "application/pdf", originalName: "Nera sample.pdf",
              }]);
              if (table === actual.schema.asset) return Promise.resolve([{
                asset: { id: fixture.assetId }, campaign: { id: fixture.campaignId },
              }]);
              if (table === actual.schema.campaignMember) {
                return Promise.resolve(fixture.roles.has(url) ? [{ role: "maker" }] : []);
              }
              throw Error("Unexpected table in the file access test");
            },
          };
          return query;
        },
      });
      return { db: { select }, close: async () => undefined };
    },
  };
});

const createdAt = new Date("2026-12-07T09:00:00.000Z");
let currentTime = createdAt;
const stored = new TextEncoder().encode("%PDF-1.7\n");
const bucket = {
  head: async () => null,
  put: async () => undefined,
  delete: async () => undefined,
  get: vi.fn(async (_key: string) => ({ body: new Response(stored).body, size: stored.length })),
};

function makeApp() {
  const logs: Record<string, unknown>[] = [];
  const deps: AppDeps = {
    version: "test",
    now: () => currentTime,
    resolveSession: async (_request, env) => typeof env?.DATABASE_URL === "string"
      ? { userId: env.DATABASE_URL, orgRole: "member" } satisfies Session
      : null,
    probes: {
      database: async () => undefined, r2: async () => undefined, llmProvider: async () => ({}),
    },
    flags: { isEnabled: async () => true },
    logSink: (line) => logs.push(line),
    newRequestId: () => "asset-test-001",
  };
  const app = createApp(deps);
  const signingSecret = crypto.randomUUID();
  const authenticated = (path: string, user: string) => {
    const env = { DATABASE_URL: user, BUCKET: bucket, BETTER_AUTH_SECRET: signingSecret };
    return app.request(path, undefined, env as Bindings);
  };
  return { app, authenticated, logs };
}

beforeEach(() => {
  currentTime = createdAt;
  fixture.roles = new Set([fixture.userId, fixture.secondId]);
  bucket.get.mockClear();
});

describe("asset version API and private files", () => {
  // Exercises multiple signed downloads and member/expiry checks; allow headroom when running under parallel suite load.
  it("AC-ASSET-06.1 binds a signed download to a current member for five minutes", { timeout: 15_000 }, async () => {
    const { app, authenticated, logs } = makeApp();
    const issued = await authenticated("/api/versions/" + fixture.versionId + "/file-url", fixture.userId);
    expect(issued.status).toBe(200);
    const { url, expiresAt } = await issued.json() as { url: string; expiresAt: string };
    expect(expiresAt).toBe("2026-12-07T09:05:00.000Z");

    const file = await authenticated(url, fixture.userId);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(file.headers.get("cache-control")).toBe("private, no-store");
    expect(file.headers.get("content-security-policy")).toContain("sandbox");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(stored);
    expect(bucket.get).toHaveBeenCalledExactlyOnceWith(fixture.r2Key);

    expect((await authenticated(url, fixture.secondId)).status).toBe(404);
    expect((await app.request(url)).status).toBe(403);
    fixture.roles.delete(fixture.userId);
    expect((await authenticated(url, fixture.userId)).status).toBe(404);
    fixture.roles.add(fixture.userId);
    currentTime = new Date(expiresAt);
    expect((await authenticated(url, fixture.userId)).status).toBe(404);
    expect(bucket.get).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logs)).not.toContain(url);
  });

  it("AC-ASSET-06.2 returns NOT_FOUND to a signed-in user outside the campaign", async () => {
    const { authenticated } = makeApp();
    fixture.roles.delete(fixture.secondId);
    const response = await authenticated("/api/versions/" + fixture.versionId, fixture.secondId);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "NOT_FOUND" });
  });
});
