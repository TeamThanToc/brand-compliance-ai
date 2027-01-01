import { schema } from "@bcai/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";

const createDb = vi.hoisted(() => vi.fn());

vi.mock("@bcai/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@bcai/db")>(),
  createDb,
}));

// The request must resolve to submitVersion even when the contract table is reordered.
vi.mock("@bcai/contracts", async (importOriginal) => {
  const contracts = await importOriginal<typeof import("@bcai/contracts")>();
  return { ...contracts, assetRoutes: contracts.assetRoutes.toReversed() };
});

const preparer = "f875ca99-36ba-465f-9011-cd9fc91706ad";
const otherMaker = "7800060c-a2bd-4a47-8b6a-a5bafec21b7b";
const versionId = "38371810-1624-4e1a-928e-ec33e3b84701";
const assetId = "45393696-9f1c-45c5-aac0-caf1e0a8b7bc";
const campaignId = "9557ebfb-35ef-4585-9be8-a2d291cacf30";
const packId = "ff30b06e-b998-41b4-b723-f2cc1502e80d";
const submittedAt = "2026-12-08T04:00:00.000Z";
const createdAt = "2026-12-07T04:00:00.000Z";

type Version = typeof schema.assetVersion.$inferSelect;
type Run = typeof schema.checkRun.$inferInsert;
type Event = typeof schema.auditEvent.$inferInsert;
type State = { version: Version; runs: Run[]; history: Event[] };
type Work = { kind: "score" | "watchdog"; versionId: string };

function scenario(options: { missingIntent?: boolean; missingPack?: boolean; failHistory?: boolean } = {}) {
  let state: State = {
    version: {
      id: versionId, assetId, versionNo: 1, status: "draft", r2Key: "fixture-artwork",
      sha256: "a".repeat(64), originalName: "Nera sample.pdf", mime: "application/pdf",
      sizeBytes: 512, pageCount: 1, preparedBy: preparer, createdAt, channel: "social",
      intent: options.missingIntent ? null : "brand_identity", market: "SG", caption: null,
      landingUrl: null, submittedAt: null, escalated: false, statusChangedAt: createdAt,
    },
    runs: [],
    history: [],
  };
  let lastTransaction = Promise.resolve();
  const asset = { id: assetId, displayId: "AS-101" };
  const campaign = { id: campaignId, status: "active", endsAt: "2027-01-01T00:00:00.000Z" };

  function transactionQueries(staged: State) {
    const reads = new Map<unknown, () => unknown[]>([
      [schema.assetVersion, () => [staged.version]],
      [schema.asset, () => [{ asset, campaign }]],
      [schema.campaignMember, () => [{ role: "maker" }]],
      [schema.campaignPack, () => options.missingPack ? [] : [{ packId }]],
      [schema.packRule, () => [{ checkType: "logo", channels: ["social"], intents: [] }]],
      [schema.claim, () => []],
      [schema.auditEvent, () => staged.history],
    ]);

    return {
      select: () => ({
        from(table: unknown) {
          const read = reads.get(table);
          if (!read) throw new Error("Unexpected table in Submit test");
          const result = Promise.resolve(read());
          const query = {
            innerJoin: () => query,
            where: () => query,
            orderBy: () => query,
            for: () => query,
            limit: () => query,
            then: result.then.bind(result),
          };
          return query;
        },
      }),
      update(table: unknown) {
        if (table !== schema.assetVersion) throw new Error("Submit should only update the asset version");
        return {
          set: (changes: Partial<Version>) => ({
            where: () => ({
              async returning() {
                staged.version = { ...staged.version, ...changes };
                return [staged.version];
              },
            }),
          }),
        };
      },
      insert(table: unknown) {
        if (table === schema.checkRun) return { values: async (runs: Run[]) => { staged.runs.push(...runs); } };
        if (table === schema.auditEvent) return { values: async (event: Event) => {
          if (options.failHistory) throw new Error("Fixture history insert failed");
          staged.history.push(event);
        } };
        throw new Error("Unexpected insert in Submit test");
      },
    };
  }

  const transaction = <T>(run: (tx: ReturnType<typeof transactionQueries>) => Promise<T>) => {
    // Model committed rows and the asset lock. The local PostgreSQL smoke checks actual SQL behavior.
    const result = lastTransaction.then(async () => {
      const staged = structuredClone(state);
      const response = await run(transactionQueries(staged));
      state = staged;
      return response;
    });
    lastTransaction = result.then(() => undefined, () => undefined);
    return result;
  };
  createDb.mockReturnValue({ db: { transaction }, close: async () => undefined });

  const observed: State[] = [];
  const send = vi.fn(async (_work: Work, _delay?: { delaySeconds: number }) => {
    observed.push(structuredClone(state));
  });
  const app = createApp({
    version: "fixture", now: () => new Date(submittedAt),
    resolveSession: async (request) => ({ userId: request.headers.get("x-test-user") ?? preparer, orgRole: "member" }),
    probes: { database: async () => undefined, r2: async () => undefined, llmProvider: async () => ({}) },
    flags: { isEnabled: async () => true },
    logSink: () => undefined,
    newRequestId: () => "submit-fixture-001",
  });
  const env = { DATABASE_URL: "fixture", WORK: { send } };
  function submit(user = preparer, body?: string) {
    return app.request("/api/versions/" + versionId + "/submit", {
      method: "POST",
      headers: { "idempotency-key": "fixture-submit-001", "x-test-user": user, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body }),
    }, env);
  }
  return { submit, send, observed, get state() { return state; } };
}

beforeEach(() => createDb.mockReset());

describe("FR-ASSET-04 Submit", () => {
  it("AC-ASSET-04.1 commits scoring, three runs and history before either queue message", async () => {
    const flow = scenario();
    const response = await flow.submit();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: versionId, status: "scoring", submittedAt });
    expect(flow.state.version).toMatchObject({ status: "scoring", submittedAt, statusChangedAt: submittedAt });
    expect(flow.state.runs).toMatchObject([
      { versionId, packId, checkType: "logo", status: "pending", settledAt: null },
      { versionId, packId, checkType: "brand", status: "na", settledAt: submittedAt },
      { versionId, packId, checkType: "mas", status: "na", settledAt: submittedAt },
    ]);
    expect(flow.state.history).toMatchObject([{ action: "VERSION_SUBMITTED", actorId: preparer, versionId, outcome: "ok" }]);
    expect(flow.send.mock.calls).toEqual([
      [{ kind: "score", versionId }],
      [{ kind: "watchdog", versionId }, { delaySeconds: 600 }],
    ]);
    expect(flow.observed).toEqual([flow.state, flow.state]);
  });

  it("AC-ASSET-04.1 rolls back the scoring transition and sends no work if history fails", async () => {
    const flow = scenario({ failHistory: true });
    expect((await flow.submit()).status).toBe(500);
    expect(flow.state.version).toMatchObject({ status: "draft", submittedAt: null });
    expect(flow.state.runs).toHaveLength(0);
    expect(flow.state.history).toHaveLength(0);
    expect(flow.send).not.toHaveBeenCalled();
  });

  it("AC-ASSET-04.2 leaves the draft unchanged when intent or the channel pack is missing", async () => {
    for (const [options, code] of [
      [{ missingIntent: true }, "VALIDATION_FAILED"],
      [{ missingPack: true }, "NO_PACK_FOR_CHANNEL"],
    ] as const) {
      const flow = scenario(options);
      const response = await flow.submit();
      expect(await response.json()).toMatchObject({ code });
      expect(flow.state.version).toMatchObject({ status: "draft", submittedAt: null });
      expect(flow.state.runs).toHaveLength(0);
      expect(flow.state.history).toHaveLength(0);
      expect(flow.send).not.toHaveBeenCalled();
    }
  });

  it("AC-ASSET-04.3 returns identical concurrent responses and records one set of runs", async () => {
    const flow = scenario();
    const [first, repeat] = await Promise.all([flow.submit(), flow.submit()]);
    expect(first.status).toBe(200);
    expect(repeat.status).toBe(200);
    const submitted = await first.json();
    expect(await repeat.json()).toEqual(submitted);
    expect(flow.state.runs).toHaveLength(3);
    expect(flow.state.history).toHaveLength(1);

    flow.state.version.status = "in_review";
    flow.state.version.escalated = true;
    flow.state.version.statusChangedAt = "2026-12-08T04:01:00.000Z";
    flow.send.mockClear();
    expect(await (await flow.submit()).json()).toEqual(submitted);
    expect(flow.send).not.toHaveBeenCalled();
  });

  it("AC-ASSET-04.3 retries queue delivery after commit without creating more runs", async () => {
    const flow = scenario();
    flow.send.mockRejectedValueOnce(new Error("Fixture queue unavailable"));
    expect((await flow.submit()).status).toBe(500);
    expect(flow.state.version.status).toBe("scoring");
    flow.send.mockClear();

    expect((await flow.submit()).status).toBe(200);
    expect(flow.send.mock.calls).toEqual([
      [{ kind: "score", versionId }],
      [{ kind: "watchdog", versionId }, { delaySeconds: 600 }],
    ]);
    expect(flow.state.runs).toHaveLength(3);
    expect(flow.state.history).toHaveLength(1);
  });

  it("AC-ASSET-04.4 refuses a campaign Maker who did not prepare the version", async () => {
    const flow = scenario();
    const response = await flow.submit(otherMaker);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
    expect(flow.state.version).toMatchObject({ status: "draft", submittedAt: null });
    expect(flow.send).not.toHaveBeenCalled();
  });

  it("AC-ASSET-04.5 keeps the browser's measurements of the pack's pixel rules on the Submit row", async () => {
    const flow = scenario();
    const measurement = (rule: string, page = 1) => ({ rule, page, result: "fail", evidence: "The logo is 159.0 CSS px wide." });
    const body = JSON.stringify({ measurements: [measurement("NF-LG-04"), measurement("NF-LG-04", 9), measurement("NF-AD-03")] });
    expect((await flow.submit(preparer, body)).status).toBe(200);
    // Page 9 does not exist and NF-AD-03 is not a pixel rule.
    expect((flow.state.history[0]!.detail as { measurements: unknown }).measurements).toEqual([measurement("NF-LG-04")]);
  });

  it("AC-ASSET-04.5 accepts a submission without a body, and refuses one it cannot read", async () => {
    const without = scenario();
    expect((await without.submit()).status).toBe(200);
    expect(without.state.history[0]!.detail).not.toHaveProperty("measurements");
    for (const body of ["{", JSON.stringify({ measurements: [{ rule: "NF-LG-04", page: 1, result: "ok", evidence: "x" }] })]) {
      const flow = scenario();
      expect((await flow.submit(preparer, body)).status).toBe(400);
      expect(flow.state.version.status).toBe("draft");
      expect(flow.send).not.toHaveBeenCalled();
    }
  });
});
