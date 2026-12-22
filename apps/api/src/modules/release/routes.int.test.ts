// Owner: M4 (Ownership.md). Tests of the release routes (FR-REL-01 … 06) through the API shell, on an
// in-memory ReleaseStore whose transaction keeps writes only on success; the SQL and R2 calls of the
// real store are checked at the end.
import { drizzle } from "drizzle-orm/neon-serverless";
import { schema, type Db } from "@bcai/db";
import { ReleaseCandidateItemSchema, ReleaseListItemSchema, ReleaseManifestSchema, ReleaseRecordSchema, type ReleaseListItem, type Role } from "@bcai/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps, Session } from "../../env.js";
import type { CandidateRow, ExportObject, ReleaseAttempt, ReleaseStore, StoredRelease } from "./store.js";

const HASH = "a".repeat(64);
const users = { mai: "usr-mai", dung: "usr-dung", an: "usr-an", bao: "usr-bao", out: "usr-out" } as const;
const CAMPAIGN = "cmp-q1";
const V3 = "ver-101-3";

// ------------------------------------------------------------------ in-memory store

function candidate(extra: Partial<CandidateRow> = {}): CandidateRow {
  return {
    versionId: V3,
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
    campaignId: CAMPAIGN,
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

/** UC-07: v3 approved by Dung (APR-013), every gate passing. */
function attempt(extra: Partial<ReleaseAttempt> = {}): ReleaseAttempt {
  const pack = { id: "pack-print-1", ref: "NF-PACK-SG-PRINT@1.0.0", status: "published" as const };
  return {
    campaign: { id: CAMPAIGN, name: "Q1 savings", status: "active", endsAt: "2026-12-31T15:59:59.000Z" },
    asset: { id: "ast-101", displayId: "AS-101", name: "Q1 standee" },
    version: { id: V3, versionNo: 3, status: "approved", sha256: HASH, r2Key: "versions/ver-101-3", mime: "application/pdf", sizeBytes: 482113, originalName: "Q1 Standee.pdf", preparedBy: users.mai },
    latestVersionNo: 3,
    approval: { id: "dec-2", displayId: "APR-013", actorId: users.dung, actorName: "Dung Tran" },
    packs: [
      { ...pack, checkType: "logo" },
      { ...pack, checkType: "brand" },
      { ...pack, checkType: "mas" },
    ],
    naChecks: [],
    results: [
      { checkType: "logo", band: "fail", modelId: "gemini-flash", promptVersion: "logo-2", at: "2026-12-04T01:00:00.000Z" },
      { checkType: "brand", band: "pass", modelId: "gemini-flash", promptVersion: "brand-2", at: "2026-12-04T01:00:00.000Z" },
      { checkType: "mas", band: "review", modelId: "gemini-flash", promptVersion: "mas-3", at: "2026-12-04T01:00:00.000Z" },
    ],
    overrides: [{ checkType: "logo", toBand: "pass", at: "2026-12-05T02:00:00.000Z" }],
    decisions: [
      { displayId: "DEC-7", kind: "override", actorName: "Dung Tran", at: "2026-12-05T02:00:00.000Z", checkType: "logo", toBand: "pass", comment: "Partner logo is on the allowed list." },
      { displayId: "APR-013", kind: "approve", actorName: "Dung Tran", at: "2026-12-05T03:05:00.000Z", checkType: null, toBand: null, comment: null },
    ],
    marks: [],
    releaserName: "An Ng",
    ...extra,
  };
}

const memory = vi.hoisted(() => ({
  candidates: [] as CandidateRow[],
  listed: [] as ReleaseListItem[],
  stored: {} as Record<string, string | null>,
  attempts: {} as Record<string, ReleaseAttempt>,
  roles: {} as Record<string, Role[]>,
  releases: [] as StoredRelease[],
  released: [] as string[],
  events: [] as Record<string, unknown>[],
  refusals: [] as Record<string, unknown>[],
  exports: [] as ExportObject[],
  failExport: false,
  seq: 20,
  closed: 0,
}));

function memoryStore(): ReleaseStore {
  return {
    candidates: async () => memory.candidates,
    releases: async (who) => (memory.roles[who.userId]?.includes("admin") || who.orgRole === "org_admin" ? memory.listed : []),
    storedSha256: async (key) => (key in memory.stored ? memory.stored[key]! : HASH),
    campaignOfVersion: async (id) => (memory.attempts[id] ? CAMPAIGN : null),
    campaignRoles: async (_c, u) => memory.roles[u] ?? [],
    async transaction(work) {
      const pending = { releases: [] as StoredRelease[], released: [] as string[], events: [] as Record<string, unknown>[] };
      const value = await work({
        existingRelease: async (id) => memory.releases.find((r) => r.versionId === id) ?? null,
        attempt: async (id) => {
          const a = memory.attempts[id];
          return a ? { ...structuredClone(a), version: { ...a.version, status: memory.released.includes(id) ? "released" : a.version.status } } : null;
        },
        nextDisplayId: async () => `REL-${String(++memory.seq).padStart(3, "0")}`,
        insertRelease: async (row) => void pending.releases.push(row),
        markReleased: async (id) => void pending.released.push(id),
        recordEvent: async (ctx, input) => void pending.events.push({ ...ctx, ...input }),
      });
      memory.releases.push(...pending.releases);
      memory.released.push(...pending.released);
      memory.events.push(...pending.events);
      return value;
    },
    releaseById: async (id) => {
      const r = memory.releases.find((x) => x.id === id);
      return r ? { release: r, campaignId: CAMPAIGN, campaignOwnerId: users.an, assetId: "ast-101", originalName: "Q1 Standee.pdf", mime: "application/pdf" } : null;
    },
    writeExport: async (objects) => {
      if (memory.failExport) throw new Error("R2: checksum mismatch");
      memory.exports.push(...objects);
    },
    deleteExport: async (keys) => {
      memory.exports = memory.exports.filter((o) => !keys.includes(o.key));
    },
    readExportObject: async (key) => {
      const obj = memory.exports.find((o) => o.key === key);
      if (!obj) return null;
      const bytes = new TextEncoder().encode("text" in obj.body ? obj.body.text : "%PDF-1.7\n");
      return { body: new Response(bytes).body!, size: bytes.length };
    },
    recordExport: async (ctx, input) => void memory.events.push({ ...ctx, ...input }),
    recordRefusal: async (ctx, input) => void memory.refusals.push({ ...ctx, ...input }),
    close: async () => void memory.closed++,
  };
}

vi.mock("./store.js", async (orig) => ({ ...(await orig<typeof import("./store.js")>()), openReleaseStore: () => memoryStore() }));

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

const as = (userId: string, orgRole: Session["orgRole"] = "member"): Session => ({ userId, orgRole });
const release = (userId: string, versionId = V3) => setup(as(userId)).request(`/api/versions/${versionId}/release`, { method: "POST", headers: { "Idempotency-Key": "key-1" } });
const list = async (userId: string) => {
  const res = await setup(as(userId)).request("/api/releases/candidates");
  return { status: res.status, body: (await res.json()) as Array<Record<string, any>> };
};

beforeEach(() => {
  Object.assign(memory, { listed: [], candidates: [], stored: {}, releases: [], released: [], events: [], refusals: [], exports: [], failExport: false, seq: 20, closed: 0 });
  memory.attempts = { [V3]: attempt() };
  memory.roles = { [users.mai]: ["maker"], [users.dung]: ["checker"], [users.an]: ["admin"], [users.bao]: ["admin"] };
});

// ------------------------------------------------------------------ FR-REL-01

describe("FR-REL-01 release list", () => {
  it("AC-REL-01.1 shows an approved v2 whose asset now has v3 as superseded, with gate 2 failing", async () => {
    memory.candidates = [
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
    expect(body.map((i) => i.versionId)).toEqual([V3, "ver-102-2"]);
    expect(body[0]).toMatchObject({ displayRef: "AS-101 v3", canRelease: true, blockedReason: null, approvalDisplayId: "APR-013", approvingCheckerName: "Dung Tran" });
  });

  it("shows the versions the reader prepared or approved with gate 7 failing and the reason", async () => {
    memory.candidates = [candidate()];
    for (const who of [users.mai, users.dung]) {
      const [item] = (await list(who)).body;
      expect(item).toMatchObject({ canRelease: false, blockedReason: "Separation of duties: you prepared or approved this version." });
      expect(item!.gates.filter((g: { passed: boolean }) => !g.passed).map((g: { gate: number }) => g.gate)).toEqual([7]);
    }
  });

  it("recomputes gates at load time: R2 checksum, campaign end date, revoked pack", async () => {
    memory.candidates = [
      candidate({ versionId: "v-hash", r2Key: "k-hash" }),
      candidate({ versionId: "v-ended", campaignEndsAt: "2026-12-01T15:59:59.000Z" }),
      candidate({ versionId: "v-pack", packs: [{ ref: "NF-PACK-SG-PRINT@1.0.0", status: "revoked" }] }),
    ];
    memory.stored = { "k-hash": "b".repeat(64) };
    const failing = Object.fromEntries((await list(users.an)).body.map((i) => [i.versionId, i.gates.filter((g: { passed: boolean }) => !g.passed).map((g: { gate: number }) => g.gate)]));
    expect(failing).toEqual({ "v-hash": [3], "v-ended": [4], "v-pack": [5] });
  });

  it("answers an empty list, NOT_FOUND while release.enabled is off and FORBIDDEN without a session", async () => {
    expect((await list(users.out)).body).toEqual([]);
    expect((await setup(as(users.an), false).request("/api/releases/candidates")).status).toBe(404);
    expect((await setup(null).request("/api/releases/candidates")).status).toBe(403);
  });
});

describe("FR-REL-04 Released list", () => {
  const row: ReleaseListItem = {
    id: "rel-1", displayId: "REL-021", versionId: V3, versionNo: 3, assetId: "ast-101", assetDisplayId: "AS-101", assetName: "Q1 Standee",
    campaignId: CAMPAIGN, campaignName: "Nera Q1 Launch", releasedByName: "An Ng", releasedAt: "2026-12-06T08:45:00.000Z",
  };

  it("FR-REL-04 lists the releases the store returns for the reader, in the contract's shape", async () => {
    memory.listed = [row];
    const res = await setup(as(users.an)).request("/api/releases");
    expect(res.status).toBe(200);
    const body = (await res.json()) as unknown[];
    expect(body).toEqual([row]);
    for (const item of body) expect(ReleaseListItemSchema.safeParse(item).success).toBe(true);
    expect(await (await setup(as(users.mai)).request("/api/releases")).json()).toEqual([]);
  });

  it("FR-REL-04 answers NOT_FOUND while release.enabled is off and FORBIDDEN without a session", async () => {
    expect((await setup(as(users.an), false).request("/api/releases")).status).toBe(404);
    expect((await setup(null).request("/api/releases")).status).toBe(403);
  });
});

// ------------------------------------------------------------------ FR-REL-02 … 06

describe("FR-REL-02 release a version", () => {
  it("AC-REL-02.1 releases an approved latest version for a third person who is Admin: one REL and the version released", async () => {
    const res = await release(users.an);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(ReleaseRecordSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({ displayId: "REL-021", versionId: V3, approvalId: "dec-2", packIds: ["pack-print-1"], sha256: HASH, releasedBy: users.an, releasedAt: "2026-12-07T04:00:00.000Z" });
    expect(memory.releases).toHaveLength(1);
    expect(memory.released).toEqual([V3]);
    expect(memory.events).toEqual([
      expect.objectContaining({ action: "VERSION_RELEASED", versionId: V3, releaseId: body.id, fileSha256: HASH, campaignId: CAMPAIGN, actor: { userId: users.an, roles: ["admin"] } }),
    ]);
    expect(memory.refusals).toEqual([]);
  });

  it("returns the same release to a repeat, and writes nothing more", async () => {
    const first = await (await release(users.an)).json();
    const again = await release(users.bao);
    expect(again.status).toBe(201);
    expect((await again.json()).id).toBe(first.id);
    expect(memory.releases).toHaveLength(1);
    expect(memory.events).toHaveLength(1);
    expect(memory.exports).toHaveLength(3);
  });

  it("AC-REL-02.4 blocks on gate 3 when R2's checksum differs from the recorded hash, and records it", async () => {
    memory.stored = { "versions/ver-101-3": "0".repeat(64) };
    const res = await release(users.an);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "GATE_BLOCKED", message: "Stored file checksum does not match the upload hash.", requestId: "req-00000088" });
    expect(memory.refusals).toEqual([
      expect.objectContaining({
        action: "RELEASE_BLOCKED",
        outcome: "blocked",
        reason: "Gate 3: Stored file checksum does not match the upload hash.",
        versionId: V3,
        fileSha256: HASH,
        detail: { failingGates: [3], errorCode: "GATE_BLOCKED" },
      }),
    ]);
    expect([memory.releases, memory.released, memory.events, memory.exports]).toEqual([[], [], [], []]);
  });

  it("names every failing gate in the history when several fail", async () => {
    memory.attempts[V3] = attempt({ latestVersionNo: 4, campaign: { id: CAMPAIGN, name: "Q1 savings", status: "active", endsAt: "2026-11-30T15:59:59.000Z" } });
    const res = await release(users.an);
    expect((await res.json()).message).toBe("A release gate is not met.");
    expect(memory.refusals[0]).toMatchObject({ detail: { failingGates: [2, 4], errorCode: "GATE_BLOCKED" } });
    expect(memory.refusals[0]!.reason).toContain("ended on 30 Nov 2026 (Singapore time)");
  });

  it("refuses a Maker or Checker without the Admin role with FORBIDDEN and records it; NOT_FOUND outside the campaign", async () => {
    expect((await release(users.mai)).status).toBe(403);
    expect(memory.refusals).toEqual([expect.objectContaining({ action: "RELEASE", outcome: "denied", versionId: V3 })]);
    expect((await release(users.out)).status).toBe(404);
    expect((await release(users.an, "ver-unknown")).status).toBe(404);
    expect(memory.releases).toEqual([]);
  });

  it("releases nothing when R2 refuses an export file", async () => {
    memory.failExport = true;
    expect((await release(users.an)).status).toBe(500);
    expect([memory.releases, memory.released, memory.events, memory.refusals]).toEqual([[], [], [], []]);
  });
});

describe("FR-REL-03 blocked releases", () => {
  it("AC-REL-03.3 blocks the approving Checker who also holds Admin on gate 7 with SEPARATION_OF_DUTIES", async () => {
    memory.roles[users.dung] = ["checker", "admin"];
    const res = await release(users.dung);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("SEPARATION_OF_DUTIES");
    expect(memory.refusals).toEqual([
      expect.objectContaining({ action: "RELEASE_BLOCKED", outcome: "denied", detail: { failingGates: [7], errorCode: "SEPARATION_OF_DUTIES" }, actor: { userId: users.dung, roles: ["checker", "admin"] } }),
    ]);
    expect(memory.releases).toEqual([]);
  });
});

describe("FR-REL-04 manifest", () => {
  it("AC-REL-04.1 stores a manifest with every field, whose hash equals the version's recorded hash", async () => {
    const { manifest } = await (await release(users.an)).json();
    expect(ReleaseManifestSchema.strict().safeParse(manifest).success).toBe(true);
    expect(manifest).toEqual({
      releaseId: memory.releases[0]!.id,
      displayId: "REL-021",
      campaignId: CAMPAIGN,
      campaignName: "Q1 savings",
      assetDisplayId: "AS-101",
      assetName: "Q1 standee",
      versionNo: 3,
      fileSha256: HASH,
      mime: "application/pdf",
      sizeBytes: 482113,
      approvalId: "dec-2",
      approvalDisplayId: "APR-013",
      approvingCheckerName: "Dung Tran",
      packsPerCheck: { logo: "NF-PACK-SG-PRINT@1.0.0", brand: "NF-PACK-SG-PRINT@1.0.0", mas: "NF-PACK-SG-PRINT@1.0.0" },
      modelsAndPrompts: [
        { checkType: "logo", modelId: "gemini-flash", promptVersion: "logo-2" },
        { checkType: "brand", modelId: "gemini-flash", promptVersion: "brand-2" },
        { checkType: "mas", modelId: "gemini-flash", promptVersion: "mas-3" },
      ],
      finalBands: { logo: "pass", brand: "pass", mas: "review", overall: "review" },
      releasedById: users.an,
      releasedByName: "An Ng",
      releasedAtUtc: "2026-12-07T04:00:00.000Z",
      releasedAtSgt: "2026-12-07 12:00:00 SGT",
    });
    expect(memory.releases[0]!.manifest).toEqual(manifest);
  });
});

describe("FR-REL-05 export package", () => {
  it("AC-REL-05.1 writes the three files, the released file under R2's SHA-256 check equal to the manifest's hash", async () => {
    const body = await (await release(users.an)).json();
    const dir = `exports/${body.id}/`;
    expect(memory.exports.map((o) => o.key)).toEqual([`${dir}q1-standee.pdf`, `${dir}REL-021-manifest.json`, `${dir}REL-021-summary.html`]);
    const [file, manifestJson, summary] = memory.exports;
    expect(file).toEqual({ key: `${dir}q1-standee.pdf`, contentType: "application/pdf", body: { copyFrom: "versions/ver-101-3" }, sha256: body.manifest.fileSha256 });
    expect(JSON.parse((manifestJson!.body as { text: string }).text)).toEqual(body.manifest);
    expect((summary!.body as { text: string }).text).toContain("APR-013 by Dung Tran");
    expect(memory.releases[0]!.exportR2Key).toBe(dir);
    expect(body.exportFiles).toMatchObject({ releasedAssetFileName: "q1-standee.pdf", manifestJsonFileName: "REL-021-manifest.json", htmlSummaryFileName: "REL-021-summary.html" });
  });

  it("serves the release detail to campaign members, NOT_FOUND to anyone else", async () => {
    const { id } = await (await release(users.an)).json();
    const detail = await setup(as(users.mai)).request(`/api/releases/${id}`);
    expect(detail.status).toBe(200);
    expect(ReleaseRecordSchema.safeParse(await detail.json()).success).toBe(true);
    expect((await setup(as(users.out)).request(`/api/releases/${id}`)).status).toBe(404);
    expect((await setup(as(users.an)).request("/api/releases/rel-unknown")).status).toBe(404);
  });

  it("AC-REL-05.1 issues signed export download links for Admins/owners, refuses non-Admins, and records RELEASE_EXPORTED", async () => {
    const env = { BETTER_AUTH_SECRET: "test-export-signing-secret" };
    const created = await setup(as(users.an)).request(`/api/versions/${V3}/release`, {
      method: "POST",
      headers: { "Idempotency-Key": "key-signed-1" },
    }, env);
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.exportFiles.manifestJsonUrl).toMatch(/^\/api\/releases\/exports\//);

    const download = await setup(as(users.an)).request(body.exportFiles.manifestJsonUrl, undefined, env);
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toContain("attachment;");
    expect(download.headers.get("content-security-policy")).toContain("sandbox");
    expect(download.headers.get("x-content-type-options")).toBe("nosniff");
    expect(JSON.parse(await download.text())).toEqual(body.manifest);
    expect(memory.events.some((e) => e.action === "RELEASE_EXPORTED" && e.releaseId === body.id)).toBe(true);

    // Token is bound to the user who requested it, and Makers cannot download exports even with their own link.
    expect((await setup(as(users.mai)).request(body.exportFiles.manifestJsonUrl, undefined, env)).status).toBe(404);
    const makerDetail = await (await setup(as(users.mai)).request(`/api/releases/${body.id}`, undefined, env)).json();
    const makerDownload = await setup(as(users.mai)).request(makerDetail.exportFiles.manifestJsonUrl, undefined, env);
    expect(makerDownload.status).toBe(403);
    expect(memory.refusals.some((r) => r.action === "RELEASE_EXPORTED" && r.outcome === "denied")).toBe(true);
  });
});

// ------------------------------------------------------------------ the real store

describe("release store", () => {
  const capture = () => {
    const sent: { text: string; params: unknown[] }[] = [];
    const client = {
      async query(q: string | { text: string }, params: unknown[] = []) {
        sent.push({ text: typeof q === "string" ? q : q.text, params });
        return { rows: [], fields: [], rowCount: 0, command: "SELECT" };
      },
    };
    return { sent, db: drizzle({ client: client as never, schema }) as unknown as Db };
  };

  it("AC-REL-01.1 reads approved versions in the reader's Admin campaigns with the asset's latest live version", async () => {
    const { drizzleReleaseStore } = await vi.importActual<typeof import("./store.js")>("./store.js");
    const { sent, db } = capture();
    expect(await drizzleReleaseStore(db).candidates(users.an)).toEqual([]);
    const { text, params } = sent[0]!;
    expect(text).toContain(`"asset_version"."status" = $`);
    expect(text).toMatch(/"asset"\."campaign_id" in \(select "campaign_id" from "campaign_member" where \("campaign_member"\."user_id" = \$\d+ and "campaign_member"\."role" = \$\d+\)\)/);
    expect(text).toContain(`(select max(lv.version_no) from asset_version lv where lv.asset_id = "asset"."id" and lv.status <> 'discarded')`);
    expect(params).toEqual(expect.arrayContaining(["approved", users.an, "admin"]));
    expect(sent).toHaveLength(1);
  });

  it("locks the version and its asset inside the release transaction, and rolls back on NOT_FOUND", async () => {
    const { drizzleReleaseStore } = await vi.importActual<typeof import("./store.js")>("./store.js");
    const { sent, db } = capture();
    await expect(drizzleReleaseStore(db).transaction((tx) => tx.attempt(V3, users.an).then((a) => (a ? a : Promise.reject(new Error("none")))))).rejects.toThrow("none");
    expect(sent.map((s) => s.text.split(" ")[0])).toEqual(["begin", "select", "rollback"]);
    expect(sent[1]!.text).toMatch(/where "asset_version"\."id" = \$1 for update of "asset_version", "asset"$/);
  });

  it("reads gate 3's checksum from R2's head and writes the export with R2's SHA-256 check", async () => {
    const { drizzleReleaseStore, sha256OfHead } = await vi.importActual<typeof import("./store.js")>("./store.js");
    const bytes = new Uint8Array(32).fill(0xab);
    expect(sha256OfHead({ checksums: { sha256: bytes.buffer } })).toBe("ab".repeat(32));
    expect(sha256OfHead({ checksums: {} })).toBeNull();
    expect(sha256OfHead(null)).toBeNull();

    const puts: unknown[][] = [];
    const bucket = {
      head: vi.fn(async (key: string) => (key === "ok" ? { checksums: { sha256: bytes.buffer } } : Promise.reject(new Error("R2 down")))),
      get: vi.fn(async (key: string) => (key === "versions/v" ? { body: "FILE" } : null)),
      put: vi.fn(async (...args: unknown[]) => void puts.push(args)),
    };
    const store = drizzleReleaseStore({} as Db, bucket);
    expect(await store.storedSha256("ok")).toBe("ab".repeat(32));
    expect(await store.storedSha256("broken")).toBeNull();
    expect(await drizzleReleaseStore({} as Db).storedSha256("ok")).toBeNull();

    await store.writeExport([
      { key: "exports/r/file.pdf", contentType: "application/pdf", body: { copyFrom: "versions/v" }, sha256: HASH },
      { key: "exports/r/m.json", contentType: "application/json", body: { text: "{}" } },
    ]);
    expect(puts).toEqual([
      ["exports/r/file.pdf", "FILE", { sha256: HASH, httpMetadata: { contentType: "application/pdf" } }],
      ["exports/r/m.json", "{}", { httpMetadata: { contentType: "application/json" } }],
    ]);
    await expect(store.writeExport([{ key: "k", contentType: "x", body: { copyFrom: "missing" } }])).rejects.toThrow(/missing/);
    await expect(drizzleReleaseStore({} as Db).writeExport([])).rejects.toThrow(/BUCKET/);
  });
});
