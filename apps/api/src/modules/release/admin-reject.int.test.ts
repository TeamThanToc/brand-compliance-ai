// Owner: M4 (Ownership.md). Tests of the Admin reject (FR-REL-07) on an in-memory store whose
// transaction keeps writes only on success; the SQL of the real store is checked at the end.
import { drizzle } from "drizzle-orm/neon-serverless";
import { schema, type Db } from "@bcai/db";
import { DecisionSchema, type Decision, type Role, type VersionStatus } from "@bcai/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiFailure } from "../../errors.js";
import { adminRejectApproved, drizzleAdminRejectStore, type AdminRejectRequest, type AdminRejectStore, type LockedVersion } from "./admin-reject.js";
import { IN_FLIGHT_STATUSES } from "../../../../../packages/domain/src/release/index.js";

const V2 = "ver-101-2";
const HASH = "a".repeat(64);
const users = { mai: "usr-mai", dung: "usr-dung", an: "usr-an", out: "usr-out" } as const;

let state: {
  version: LockedVersion;
  roles: Record<string, Role[]>;
  decisions: Decision[];
  events: Record<string, unknown>[];
  refusals: Record<string, unknown>[];
  seq: number;
};

function memoryStore(): AdminRejectStore {
  return {
    campaignOfVersion: async (id) => (id === V2 ? "cmp-q1" : null),
    campaignRoles: async (_c, u) => state.roles[u] ?? [],
    async transaction(work) {
      const pending = { decisions: [] as Decision[], status: null as VersionStatus | null, events: [] as Record<string, unknown>[] };
      const value = await work({
        decisionByKey: async (key) => state.decisions.find((d) => d.idempotencyKey === key) ?? null,
        lockVersion: async (id) => (id === V2 ? { ...state.version } : null),
        nextDecisionDisplayId: async () => `DEC-${String(++state.seq).padStart(3, "0")}`,
        insertDecision: async (d) => void pending.decisions.push(d),
        setRejected: async () => void (pending.status = "rejected"),
        recordEvent: async (ctx, input) => void pending.events.push({ ...ctx, ...input }),
      });
      state.decisions.push(...pending.decisions);
      if (pending.status) state.version.status = pending.status;
      state.events.push(...pending.events);
      return value;
    },
    recordRefusal: async (ctx, input) => void state.refusals.push({ ...ctx, ...input }),
  };
}

beforeEach(() => {
  state = {
    version: { id: V2, status: "approved", preparedBy: users.mai, sha256: HASH, assetId: "ast-101", campaignId: "cmp-q1" },
    roles: { [users.mai]: ["maker"], [users.dung]: ["checker"], [users.an]: ["admin"] },
    decisions: [],
    events: [],
    refusals: [],
    seq: 30,
  };
});

const reject = (userId: string, input: Partial<AdminRejectRequest["input"]> = {}, versionId = V2) =>
  adminRejectApproved({
    store: memoryStore(),
    actor: { userId, orgRole: "member" },
    requestId: "req-00000123",
    versionId,
    input: { expectedStatus: "approved", comment: "Legal asked for the new disclaimer wording.", idempotencyKey: "key-1", ...input },
    now: new Date("2026-12-07T05:00:00.000Z"),
  });

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return e instanceof ApiFailure ? e.code : String(e);
  }
};

describe("FR-REL-07 Admin rejects an approved version", () => {
  it("AC-REL-07.1 rejects the approved version with a reject decision by that Admin, and the Maker can start the next version", async () => {
    const d = await reject(users.an);
    expect(DecisionSchema.safeParse(d).success).toBe(true);
    expect(d).toMatchObject({ displayId: "DEC-031", versionId: V2, kind: "reject", actorRole: "admin", actorId: users.an, comment: "Legal asked for the new disclaimer wording.", createdAt: "2026-12-07T05:00:00.000Z" });
    expect(state.decisions).toEqual([d]);
    expect(state.version.status).toBe("rejected");
    expect(IN_FLIGHT_STATUSES).not.toContain(state.version.status);
    expect(state.events).toEqual([
      expect.objectContaining({ action: "ADMIN_REJECTED_APPROVED", versionId: V2, decisionId: d.id, fileSha256: HASH, actor: { userId: users.an, roles: ["admin"] }, requestId: "req-00000123" }),
    ]);
  });

  it("AC-REL-07.2 refuses the preparer who holds the Admin role with SEPARATION_OF_DUTIES and records the denied attempt", async () => {
    state.roles[users.mai] = ["maker", "admin"];
    expect(await codeOf(reject(users.mai))).toBe("SEPARATION_OF_DUTIES");
    expect(state.version.status).toBe("approved");
    expect(state.decisions).toEqual([]);
    expect(state.refusals).toEqual([
      expect.objectContaining({ action: "ADMIN_REJECTED_APPROVED", outcome: "denied", reason: "SEPARATION_OF_DUTIES: You prepared this version, so you cannot reject it.", versionId: V2, detail: { errorCode: "SEPARATION_OF_DUTIES" } }),
    ]);
  });

  it("AC-REL-07.3 refuses a reject without a reason with VALIDATION_FAILED and changes nothing", async () => {
    for (const comment of [undefined, "", "   ", "too short"]) expect(await codeOf(reject(users.an, { comment, idempotencyKey: `k-${comment}` }))).toBe("VALIDATION_FAILED");
    expect([state.version.status, state.decisions, state.events, state.refusals]).toEqual(["approved", [], [], []]);
  });

  it("returns the first decision to a repeat with the same key, and refuses the key on another version", async () => {
    const first = await reject(users.an);
    expect(await reject(users.an)).toEqual(first);
    expect(state.decisions).toHaveLength(1);
    expect(state.events).toHaveLength(1);
    state.decisions[0] = { ...first, versionId: "ver-other" };
    expect(await codeOf(reject(users.an))).toBe("VALIDATION_FAILED");
  });

  it("AC-REL-07.2 refuses cross-user idempotency key replay by a non-Admin or another Admin", async () => {
    const first = await reject(users.an);
    expect(first.kind).toBe("reject");
    expect(await codeOf(reject(users.dung))).toBe("FORBIDDEN");
    state.roles[users.dung] = ["checker", "admin"];
    expect(await codeOf(reject(users.dung))).toBe("VALIDATION_FAILED");
  });

  it("refuses a Checker with FORBIDDEN (recorded), a stale screen with STALE_VERSION, and outsiders with NOT_FOUND", async () => {
    expect(await codeOf(reject(users.dung))).toBe("FORBIDDEN");
    expect(state.refusals).toEqual([expect.objectContaining({ outcome: "denied", detail: { errorCode: "FORBIDDEN" } })]);
    expect(await codeOf(reject(users.an, { expectedStatus: "in_review" }))).toBe("STALE_VERSION");
    expect(await codeOf(reject(users.out))).toBe("NOT_FOUND");
    expect(await codeOf(reject(users.an, {}, "ver-unknown"))).toBe("NOT_FOUND");
    expect(state.refusals).toHaveLength(1);
  });

  it("refuses a version that is already released with INVALID_TRANSITION", async () => {
    state.version.status = "released";
    expect(await codeOf(reject(users.an, { expectedStatus: "released" }))).toBe("INVALID_TRANSITION");
  });
});

describe("Admin reject store", () => {
  it("locks the version, takes the DEC id from its sequence and only moves approved to rejected", async () => {
    const sent: string[] = [];
    const client = {
      async query(q: string | { text: string }) {
        const text = typeof q === "string" ? q : q.text;
        sent.push(text);
        if (text.includes("nextval")) return { rows: [{ id: "DEC-031" }], fields: [], rowCount: 1, command: "SELECT" };
        return { rows: [], fields: [], rowCount: 0, command: "SELECT" };
      },
    };
    const store = drizzleAdminRejectStore(drizzle({ client: client as never, schema }) as unknown as Db);
    const id = await store.transaction(async (tx) => {
      expect(await tx.lockVersion(V2)).toBeNull();
      await tx.setRejected(V2);
      return tx.nextDecisionDisplayId();
    });
    expect(id).toBe("DEC-031");
    expect(sent[0]).toMatch(/^begin/);
    expect(sent[1]).toMatch(/where "asset_version"\."id" = \$1 for update of "asset_version"$/);
    expect(sent[2]).toMatch(/^update "asset_version" set "status" = \$1, "escalated" = \$2, "status_changed_at" = now\(\) where \("asset_version"\."id" = \$3 and "asset_version"\."status" = \$4\)$/);
    expect(sent[3]).toContain("nextval('decision_display_seq')");
    expect(sent.at(-1)).toMatch(/^commit/);
  });
});
