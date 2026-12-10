import { schema } from "@bcai/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { campaignAssets } from "../../campaign-assets.js";
import type { AppDeps, Bindings, Session } from "../../env.js";

const mock = vi.hoisted(() => ({
  createDb: vi.fn(),
}));

vi.mock("@bcai/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@bcai/db")>(),
  createDb: mock.createDb,
}));

const versionId = "38371810-1624-4e1a-928e-ec33e3b84701";
const assetId = "45393696-9f1c-45c5-aac0-caf1e0a8b7bc";
const campaignId = "9557ebfb-35ef-4585-9be8-a2d291cacf30";
const preparerId = "f875ca99-36ba-465f-9011-cd9fc91706ad";
const otherUserId = "7800060c-a2bd-4a47-8b6a-a5bafec21b7b";

function makeScoringApp(auditEvents: unknown[], roles: string[], runRow: Partial<typeof schema.checkRun.$inferSelect>) {
  const version = {
    id: versionId, assetId, versionNo: 1, status: "scoring_failed", r2Key: "k",
    sha256: "a".repeat(64), originalName: "a.pdf", mime: "application/pdf", sizeBytes: 100, pageCount: 1,
    preparedBy: preparerId, createdAt: "2026-12-07T10:00:00.000Z", channel: "social", intent: "product_offer",
    market: "SG", caption: null, landingUrl: null, submittedAt: "2026-12-07T10:01:00.000Z", escalated: false,
    statusChangedAt: "2026-12-07T10:02:00.000Z",
  };
  const run = {
    id: "11111111-1111-4111-8111-111111111111", displayId: "RUN-0001", versionId, checkType: "logo", round: 1,
    status: "failed", naReason: null, packId: "22222222-2222-4222-8222-222222222222", attempts: 4,
    leaseUntil: null, errorCode: "provider_error", errorMessage: "Gemini HTTP 500: internal stack trace",
    createdAt: "2026-12-07T10:01:00.000Z", settledAt: "2026-12-07T10:02:00.000Z", ...runRow,
  };
  const reads = new Map<unknown, () => unknown[]>([
    [schema.assetVersion, () => [version]],
    [schema.asset, () => [{ asset: { id: assetId, displayId: "AS-101", campaignId }, campaign: { id: campaignId, status: "active", endsAt: "2027-01-01T00:00:00.000Z" }, ownerName: "An" }]],
    [schema.campaignMember, () => roles.map((role) => ({ role }))],
    [schema.checkRun, () => [run]],
  ]);
  const queryable = {
    select: () => ({
      from(table: unknown) {
        const result = Promise.resolve((reads.get(table) ?? (() => []))());
        const q = {
          innerJoin: () => q,
          where: () => q,
          orderBy: () => q,
          for: () => q,
          limit: () => q,
          then: result.then.bind(result),
        };
        return q;
      },
    }),
    selectDistinctOn: () => ({
      from(table: unknown) {
        const result = Promise.resolve((reads.get(table) ?? (() => []))());
        const q = { where: () => q, orderBy: () => q, then: result.then.bind(result) };
        return q;
      },
    }),
    insert: (table: unknown) => ({
      values: async (row: unknown) => {
        if (table === schema.auditEvent) auditEvents.push(row);
      },
    }),
  };
  const db = {
    ...queryable,
    transaction: async <T>(fn: (tx: typeof queryable) => Promise<T>) => fn(queryable),
  };
  mock.createDb.mockReturnValue({ db, close: async () => undefined });
  const deps: AppDeps = {
    version: "test", now: () => new Date("2026-12-07T10:05:00.000Z"),
    resolveSession: async () => ({ userId: otherUserId, orgRole: "member" }) satisfies Session,
    probes: { database: async () => undefined, r2: async () => undefined, llmProvider: async () => ({}) },
    flags: { isEnabled: async () => true },
    logSink: () => undefined, newRequestId: () => "req-score-1",
  };
  return createApp(deps);
}

beforeEach(() => mock.createDb.mockReset());

describe("scoring routes and integration ports", () => {
  it("AC-SCORE-08.2 sanitizes raw provider error messages and clamps attempts on scoring progress", async () => {
    const app = makeScoringApp([], ["maker"], {});
    const res = await app.request(`/api/versions/${versionId}/progress`, undefined, { DATABASE_URL: "mock" } as Bindings);
    expect(res.status).toBe(200);
    const body = await res.json() as { runs: { attempts: number; errorMessage: string }[] };
    expect(body.runs[0]?.attempts).toBe(3);
    expect(body.runs[0]?.errorMessage).toBe("AI service error");
  });

  it("AC-HIST-01.1 records a denied audit row when an unauthorized user calls retry", async () => {
    const events: Record<string, unknown>[] = [];
    const app = makeScoringApp(events, ["checker"], {});
    const res = await app.request(`/api/versions/${versionId}/retry`, { method: "POST" }, {
      DATABASE_URL: "mock", WORK: { send: async () => undefined },
    } as Bindings);
    expect(res.status).toBe(403);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "SCORING_RETRIED", outcome: "denied", versionId, actorId: otherUserId });
  });

  it("AC-SCORE-07.1 overallBands omits incomplete, failed, and all-NA versions while returning the worst settled band", async () => {
    const rows = [
      // v-draft: no runs
      // v-failed: 2 succeeded + 1 failed -> null
      { versionId: "v-failed", status: "succeeded", band: "pass" },
      { versionId: "v-failed", status: "succeeded", band: "pass" },
      { versionId: "v-failed", status: "failed", band: null },
      // v-all-na: 3 na -> null
      { versionId: "v-all-na", status: "na", band: "na" },
      { versionId: "v-all-na", status: "na", band: "na" },
      { versionId: "v-all-na", status: "na", band: "na" },
      // v-ok: pass, review, na -> review
      { versionId: "v-ok", status: "succeeded", band: "pass" },
      { versionId: "v-ok", status: "succeeded", band: "review" },
      { versionId: "v-ok", status: "na", band: "na" },
    ];
    const db = {
      async query<Row extends Record<string, unknown>>() {
        return { rows: rows as unknown as Row[] };
      },
    };
    const bands = await campaignAssets.overallBands(db, ["v-draft", "v-failed", "v-all-na", "v-ok"]);
    expect(bands.get("v-draft")).toBeUndefined();
    expect(bands.get("v-failed")).toBeUndefined();
    expect(bands.get("v-all-na")).toBeUndefined();
    expect(bands.get("v-ok")).toBe("review");
  });
});
