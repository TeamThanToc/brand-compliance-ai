import { schema } from "@bcai/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";

const { createDb, readVersion } = vi.hoisted(() => ({ createDb: vi.fn(), readVersion: vi.fn() }));

vi.mock("@bcai/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@bcai/db")>(),
  createDb,
}));
vi.mock("./data.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./data.js")>(),
  readVersion,
}));

const preparer = "f875ca99-36ba-465f-9011-cd9fc91706ad";
const otherMaker = "7800060c-a2bd-4a47-8b6a-a5bafec21b7b";
const versionId = "38371810-1624-4e1a-928e-ec33e3b84701";
const assetId = "45393696-9f1c-45c5-aac0-caf1e0a8b7bc";
const campaignId = "9557ebfb-35ef-4585-9be8-a2d291cacf30";
const now = new Date("2026-12-08T04:00:00.000Z");
const record = { channel: "social", intent: "product_offer", caption: "Nera fictional offer" };
type Version = typeof schema.assetVersion.$inferSelect;
type HistoryEntry = typeof schema.auditEvent.$inferInsert;

function fixture(status: Version["status"] = "draft") {
  const time = now.toISOString();
  let version: Version = {
    id: versionId, assetId, versionNo: 1, status, r2Key: "nera-fixture-artwork", originalName: "Nera sample.pdf",
    mime: "application/pdf", sizeBytes: 512, pageCount: 1, sha256: "a".repeat(64), preparedBy: preparer,
    createdAt: time, channel: null, intent: null, market: "SG", caption: null, landingUrl: null,
    submittedAt: status === "draft" ? null : time, statusChangedAt: time, escalated: false,
  };
  readVersion.mockImplementation(async () => ({
    version,
    asset: { id: assetId, displayId: "AS-101" },
    campaign: { id: campaignId, status: "active", endsAt: "2027-01-01T00:00:00.000Z" },
    roles: ["maker"],
  }));

  const history: HistoryEntry[] = [];
  const update = vi.fn((table: unknown) => {
    expect(table).toBe(schema.assetVersion);
    return {
      set: (changes: Partial<Version>) => ({
        where: () => ({
          async returning() {
            version = { ...version, ...changes };
            return [version];
          },
        }),
      }),
    };
  });
  const insert = (table: unknown) => {
    expect(table).toBe(schema.auditEvent);
    return { values: async (entry: HistoryEntry) => { history.push(entry); } };
  };
  const transaction = <T>(run: (tx: { update: typeof update; insert: typeof insert }) => Promise<T>) =>
    run({ update, insert });
  createDb.mockReturnValue({ db: { transaction }, close: async () => undefined });

  const app = createApp({
    version: "fixture", now: () => now,
    resolveSession: async (request) => ({ userId: request.headers.get("x-test-user") ?? preparer, orgRole: "member" }),
    probes: { database: async () => undefined, r2: async () => undefined, llmProvider: async () => ({}) },
    flags: { isEnabled: async () => true },
    logSink: () => undefined,
    newRequestId: () => "record-fixture-001",
  });

  function save(input: object, user = preparer) {
    return app.request("/api/versions/" + versionId + "/record", {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-test-user": user },
      body: JSON.stringify(input),
    }, { DATABASE_URL: "fixture" });
  }
  return { save, history, update, get version() { return version; } };
}

afterEach(() => {
  createDb.mockReset();
  readVersion.mockReset();
  vi.restoreAllMocks();
});

describe("FR-ASSET-02 submission record", () => {
  it("AC-ASSET-02.1 stores the record in the draft and writes one history row naming the changed fields", async () => {
    const flow = fixture();
    const response = await flow.save(record);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ...record, market: "SG", status: "draft" });
    expect(flow.version).toMatchObject(record);
    expect(flow.history).toMatchObject([{
      action: "SUBMISSION_UPDATED",
      outcome: "ok",
      actorId: preparer,
      versionId,
      detail: { changedFields: ["channel", "intent", "caption"] },
    }]);
  });

  it("AC-ASSET-02.2 refuses to change a record in scoring through the API", async () => {
    const flow = fixture("scoring");
    const response = await flow.save(record);
    expect(await response.json()).toMatchObject({ code: "INVALID_TRANSITION" });
    expect(flow.update).not.toHaveBeenCalled();
    expect(flow.version.status).toBe("scoring");
  });

  it("AC-ASSET-02.3 rejects non-HTTPS links and stores HTTPS as text without requesting it", async () => {
    const flow = fixture();
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No external request belongs in this test"));
    for (const landingUrl of ["http://example.com/nera", "javascript:void(0)"]) {
      const invalid = await flow.save({ ...record, landingUrl });
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toMatchObject({ code: "VALIDATION_FAILED" });
    }
    expect(flow.update).not.toHaveBeenCalled();
    expect(flow.history).toHaveLength(0);

    const landingUrl = "https://example.com/nera";
    const valid = await flow.save({ ...record, landingUrl });
    expect(valid.status).toBe(200);
    expect(flow.version.landingUrl).toBe(landingUrl);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("AC-ASSET-02.4 forbids a campaign Maker who is not the preparer from editing the record", async () => {
    const flow = fixture();
    const response = await flow.save(record, otherMaker);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(flow.update).not.toHaveBeenCalled();
  });
});

