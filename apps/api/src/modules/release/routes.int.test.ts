// Owner: M4 (Ownership.md). Tests of the release list (FR-REL-01) through the API shell, on an
// in-memory ReleaseStore; the SQL and R2 reads of the real store are checked at the end.
import { drizzle } from "drizzle-orm/neon-serverless";
import { schema, type Db } from "@bcai/db";
import { ReleaseCandidateItemSchema } from "@bcai/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps, Session } from "../../env.js";
import type { CandidateRow, ReleaseStore } from "./store.js";

const HASH = "a".repeat(64);
const users = { mai: "usr-mai", dung: "usr-dung", an: "usr-an", bao: "usr-bao" } as const;

function candidate(extra: Partial<CandidateRow> = {}): CandidateRow {
  return {
    versionId: "ver-101-3",
    versionNo: 3,
    status: "approved",
    sha256: HASH,
    r2Key: "versions/ver-101-3",
    preparedBy: users.mai,
    channel: "print",
    statusChangedAt: "2026-12-05T03:05:00.000Z",
    assetId: "ast-101",
    assetDisplayId: "AS-101",
    assetName: "Q1 standee",
    campaignId: "cmp-q1",
    campaignName: "Q1 savings",
    campaignStatus: "active",
    campaignEndsAt: "2026-12-31T15:59:59.000Z",
    latestVersionNo: 3,
    approval: { displayId: "APR-013", actorId: users.dung, actorName: "Dung Tran", at: "2026-12-05T03:05:00.000Z" },
    packs: [{ ref: "NF-PACK-SG-PRINT@1.0.0", status: "published" }],
    marks: [],
    ...extra,
  };
}

const memory = vi.hoisted(() => ({ rows: [] as CandidateRow[], stored: {} as Record<string, string | null>, readers: [] as string[], closed: 0 }));

vi.mock("./store.js", async (orig) => ({
  ...(await orig<typeof import("./store.js")>()),
  openReleaseStore: (): ReleaseStore => ({
    candidates: async (userId) => (memory.readers.push(userId), memory.rows),
    storedSha256: async (key) => (key in memory.stored ? memory.stored[key]! : HASH),
    close: async () => void memory.closed++,
  }),
}));

function setup(session: Session | null, flagOn = true) {
  const deps: AppDeps = {
    version: "test",
    now: () => new Date("2026-12-07T04:00:00.000Z"),
    resolveSession: async () => session,
    probes: { database: vi.fn(), r2: vi.fn(), llmProvider: vi.fn(async () => ({})) },
    flags: { isEnabled: async (key) => flagOn && key === "release.enabled" },
    logSink: () => undefined,
    newRequestId: () => "req-00000088",
  };
  return createApp(deps);
}

const list = async (userId: string) => {
  const res = await setup({ userId, orgRole: "member" }).request("/api/releases/candidates");
  return { status: res.status, body: (await res.json()) as Array<Record<string, any>> };
};

beforeEach(() => {
  memory.rows = [];
  memory.stored = {};
  memory.readers = [];
  memory.closed = 0;
});

describe("FR-REL-01 release list", () => {
  it("AC-REL-01.1 shows an approved v2 whose asset now has v3 as superseded, with gate 2 failing", async () => {
    memory.rows = [
      candidate({ versionId: "ver-102-2", versionNo: 2, assetId: "ast-102", assetDisplayId: "AS-102", latestVersionNo: 3, approval: { displayId: "APR-010", actorId: users.dung, actorName: "Dung Tran", at: "2026-12-06T01:00:00.000Z" } }),
      candidate(),
    ];
    const { status, body } = await list(users.an);
    expect(status).toBe(200);
    for (const item of body) expect(ReleaseCandidateItemSchema.safeParse(item).success).toBe(true);

    const v2 = body.find((i) => i.versionId === "ver-102-2")!;
    expect(v2).toMatchObject({ displayRef: "AS-102 v2", isSuperseded: true, canRelease: false, blockedReason: "v3 exists; only the latest version can be released." });
    expect(v2.gates.filter((g: { passed: boolean }) => !g.passed)).toEqual([
      { gate: 2, name: "Latest", passed: false, failureMessage: "v3 exists; only the latest version can be released." },
    ]);
    // Superseded versions are listed after the releasable ones, even when approved later.
    expect(body.map((i) => i.versionId)).toEqual(["ver-101-3", "ver-102-2"]);
    expect(body[0]).toMatchObject({ displayRef: "AS-101 v3", canRelease: true, blockedReason: null, approvalDisplayId: "APR-013", approvingCheckerName: "Dung Tran" });
  });

  it("shows the versions the reader prepared or approved with gate 7 failing and the reason", async () => {
    memory.rows = [candidate()];
    for (const who of [users.mai, users.dung]) {
      const [item] = (await list(who)).body;
      expect(item).toMatchObject({ canRelease: false, blockedReason: "Separation of duties: you prepared or approved this version." });
      expect(item!.gates.filter((g: { passed: boolean }) => !g.passed).map((g: { gate: number }) => g.gate)).toEqual([7]);
    }
    expect(memory.readers).toEqual([users.mai, users.dung]);
  });

  it("recomputes gates at load time: R2 checksum, campaign end date, revoked pack", async () => {
    memory.rows = [
      candidate({ versionId: "v-hash", r2Key: "k-hash" }),
      candidate({ versionId: "v-ended", campaignEndsAt: "2026-12-01T15:59:59.000Z" }),
      candidate({ versionId: "v-pack", packs: [{ ref: "NF-PACK-SG-PRINT@1.0.0", status: "revoked" }] }),
    ];
    memory.stored = { "k-hash": "b".repeat(64) };
    const failing = Object.fromEntries((await list(users.an)).body.map((i) => [i.versionId, i.gates.filter((g: { passed: boolean }) => !g.passed).map((g: { gate: number }) => g.gate)]));
    expect(failing).toEqual({ "v-hash": [3], "v-ended": [4], "v-pack": [5] });
  });

  it("answers an empty list when the reader is Admin nowhere, NOT_FOUND while release.enabled is off and FORBIDDEN without a session", async () => {
    expect((await list(users.bao)).body).toEqual([]);
    expect((await setup({ userId: users.an, orgRole: "member" }, false).request("/api/releases/candidates")).status).toBe(404);
    expect((await setup(null).request("/api/releases/candidates")).status).toBe(403);
    expect(memory.closed).toBe(1);
  });
});

describe("FR-REL-01 release store", () => {
  it("AC-REL-01.1 reads approved versions in the reader's Admin campaigns with the asset's latest live version", async () => {
    const { drizzleReleaseStore } = await vi.importActual<typeof import("./store.js")>("./store.js");
    const sent: { text: string; params: unknown[] }[] = [];
    const client = {
      async query(q: string | { text: string }, params: unknown[] = []) {
        sent.push({ text: typeof q === "string" ? q : q.text, params });
        return { rows: [], fields: [], rowCount: 0, command: "SELECT" };
      },
    };
    expect(await drizzleReleaseStore(drizzle({ client: client as never, schema }) as unknown as Db).candidates(users.an)).toEqual([]);
    const { text, params } = sent[0]!;
    expect(text).toContain(`"asset_version"."status" = $`);
    expect(text).toMatch(/"asset"\."campaign_id" in \(select "campaign_id" from "campaign_member" where \("campaign_member"\."user_id" = \$\d+ and "campaign_member"\."role" = \$\d+\)\)/);
    expect(text).toContain(`(select max(lv.version_no) from asset_version lv where lv.asset_id = "asset"."id" and lv.status <> 'discarded')`);
    expect(params).toEqual(expect.arrayContaining(["approved", users.an, "admin"]));
    expect(sent).toHaveLength(1); // nothing approved: no further reads
  });

  it("reads gate 3's checksum from R2's head and treats an unreadable one as null", async () => {
    const { drizzleReleaseStore, sha256OfHead } = await vi.importActual<typeof import("./store.js")>("./store.js");
    const bytes = new Uint8Array(32).fill(0xab);
    expect(sha256OfHead({ checksums: { sha256: bytes.buffer } })).toBe("ab".repeat(32));
    expect(sha256OfHead({ checksums: {} })).toBeNull();
    expect(sha256OfHead(null)).toBeNull();

    const db = {} as Db;
    const bucket = { head: vi.fn(async (key: string) => (key === "ok" ? { checksums: { sha256: bytes.buffer } } : Promise.reject(new Error("R2 down")))) };
    const store = drizzleReleaseStore(db, bucket);
    expect(await store.storedSha256("ok")).toBe("ab".repeat(32));
    expect(await store.storedSha256("broken")).toBeNull();
    expect(await drizzleReleaseStore(db).storedSha256("ok")).toBeNull();
  });
});
