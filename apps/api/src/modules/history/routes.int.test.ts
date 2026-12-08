// Owner: M4 (Ownership.md). Tests of the history routes (FR-HIST-02, FR-HIST-03) through the API shell.
// The routes run on an in-memory HistoryStore; the SQL the real store sends is checked at the end.
import { drizzle } from "drizzle-orm/neon-serverless";
import { schema, type Db } from "@bcai/db";
import { AuditEventSchema, PagedAuditEventsResponseSchema, type Role } from "@bcai/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps, Session } from "../../env.js";
import type { ActivityFilters, HistoryRow, HistoryStore } from "./store.js";

// ------------------------------------------------------------------ in-memory store

const CAMPAIGN = "0193a000-0000-7000-8000-000000000001";
const OTHER_CAMPAIGN = "0193a000-0000-7000-8000-000000000002";
const ASSET = "0193a000-0000-7000-8000-000000000101";
const V3 = "0193a000-0000-7000-8000-000000001013";
const V2 = "0193a000-0000-7000-8000-000000001012";
const users = { mai: "usr-mai", dung: "usr-dung", an: "usr-an", olivia: "usr-olivia", outsider: "usr-out" } as const;
const ROLES: Record<string, Role[]> = { [users.mai]: ["maker"], [users.dung]: ["checker"], [users.an]: ["admin"] };
const NAMES: Record<string, string> = { [users.mai]: "Mai Lee", [users.dung]: "Dung Tran", [users.an]: "An Ng" };
const HASH = "c".repeat(64);

let seq = 0;
function row(at: string, actorId: string | null, action: string, extra: Partial<HistoryRow> = {}): HistoryRow {
  seq += 1;
  return {
    id: seq,
    eventId: `evt-${seq}`,
    at,
    actorId,
    actorName: actorId ? (NAMES[actorId] ?? null) : null,
    actorRoles: actorId ? (ROLES[actorId] ?? []) : ["system"],
    action,
    outcome: "ok",
    reason: null,
    campaignId: CAMPAIGN,
    assetId: ASSET,
    versionId: V3,
    assetDisplayId: "AS-101",
    versionNo: 3,
    fileSha256: null,
    runId: null,
    packRef: null,
    decisionId: null,
    releaseId: null,
    requestId: `req-${seq}`,
    detail: {},
    ...extra,
  };
}

/** UC-13: v3 goes through upload, submit, a failed round, Retry, override, a refused self-approval, approval and release. */
function uc13Rows(): HistoryRow[] {
  seq = 0;
  return [
    row("2026-12-01T02:00:00.000Z", users.mai, "VERSION_UPLOADED", { fileSha256: HASH }),
    row("2026-12-01T02:05:00.000Z", users.mai, "VERSION_SUBMITTED", { fileSha256: HASH, packRef: "NF-PACK-SG-DIGITAL@1.0.0" }),
    row("2026-12-01T02:06:00.000Z", null, "RUN_FAILED", { runId: "run-1", detail: { errorCode: "timeout" } }),
    row("2026-12-01T02:10:00.000Z", users.mai, "SCORING_RETRIED", { runId: "run-2" }),
    row("2026-12-01T02:12:00.000Z", null, "RUN_SUCCEEDED", { runId: "run-2", detail: { model: "gemini-flash", promptVersion: "p-3" } }),
    row("2026-12-01T03:00:00.000Z", users.dung, "CHECK_OVERRIDDEN", { decisionId: "dec-1" }),
    row("2026-12-01T03:01:00.000Z", users.mai, "VERSION_APPROVED", { outcome: "denied", reason: "SEPARATION_OF_DUTIES: own version", actorRoles: ["maker", "checker"] }),
    row("2026-12-01T03:05:00.000Z", users.dung, "VERSION_APPROVED", { decisionId: "dec-2", detail: { approvalRef: "APR-013" } }),
    row("2026-12-01T04:00:00.000Z", users.an, "RELEASE_BLOCKED", { outcome: "blocked", reason: "GATE_BLOCKED: G3", versionId: V2, versionNo: 2 }),
    row("2026-12-01T04:10:00.000Z", users.an, "VERSION_RELEASED", { releaseId: "rel-1", fileSha256: HASH, detail: { releaseRef: "REL-021" } }),
    row("2026-11-30T09:00:00.000Z", users.an, "CAMPAIGN_CREATED", { assetId: null, versionId: null, assetDisplayId: null, versionNo: null }),
    row("2026-12-01T05:00:00.000Z", users.an, "VERSION_UPLOADED", { campaignId: OTHER_CAMPAIGN, assetId: null, versionId: null }),
  ];
}

const memory = vi.hoisted(() => ({ rows: [] as HistoryRow[], refusals: [] as unknown[], closed: 0 }));

const ms = (iso: string) => new Date(iso).getTime();

function memoryStore(): HistoryStore {
  const inCampaign = (id: string) => memory.rows.filter((r) => r.campaignId === id);
  return {
    campaignOfVersion: async (v) => (v === V3 || v === V2 ? CAMPAIGN : null),
    campaignExists: async (id) => id === CAMPAIGN || id === OTHER_CAMPAIGN,
    campaignRoles: async (id, u) => (id === CAMPAIGN ? (ROLES[u] ?? []) : []),
    versionEvents: async (v) => memory.rows.filter((r) => r.versionId === v).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id),
    campaignEvents: async (id, f: ActivityFilters) => {
      const action = f.action?.trim().toUpperCase();
      const all = inCampaign(id)
        .filter((r) => (!f.actorId || r.actorId === f.actorId) && (!action || r.action.includes(action)) && (!f.outcome || r.outcome === f.outcome))
        .filter((r) => (!f.assetId || r.assetId === f.assetId) && (!f.from || ms(r.at) >= ms(f.from)) && (!f.to || ms(r.at) <= ms(f.to)))
        .sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
      return { rows: all.slice((f.page - 1) * f.pageSize, f.page * f.pageSize), total: all.length };
    },
    recordRefusal: async (ctx, input) => void memory.refusals.push({ ...ctx, ...input }),
    close: async () => void memory.closed++,
  };
}

vi.mock("./store.js", async (orig) => ({ ...(await orig<typeof import("./store.js")>()), openHistoryStore: () => memoryStore() }));

function setup(session: Session | null, flagOn = true) {
  const deps: AppDeps = {
    version: "test",
    now: () => new Date("2026-12-07T10:00:00.000Z"),
    resolveSession: async () => session,
    probes: { database: vi.fn(), r2: vi.fn(), llmProvider: vi.fn(async () => ({})) },
    flags: { isEnabled: async (key) => flagOn && key === "history.enabled" },
    logSink: () => undefined,
    newRequestId: () => "req-00000077",
  };
  const app = createApp(deps);
  return { get: (path: string) => app.request(path) };
}

const as = (userId: string, orgRole: Session["orgRole"] = "member"): Session => ({ userId, orgRole });

beforeEach(() => {
  memory.rows = uc13Rows();
  memory.refusals = [];
  memory.closed = 0;
});

// ------------------------------------------------------------------ FR-HIST-02

describe("FR-HIST-02 version history", () => {
  it("AC-HIST-02.2 hides a denied attempt from a Maker and shows it to an Admin", async () => {
    const maker = await (await setup(as(users.mai)).get(`/api/versions/${V3}/history`)).json();
    const admin = await (await setup(as(users.an)).get(`/api/versions/${V3}/history`)).json();

    expect(maker.some((e: { outcome: string }) => e.outcome !== "ok")).toBe(false);
    expect(admin.filter((e: { outcome: string }) => e.outcome === "denied")).toEqual([
      expect.objectContaining({ action: "VERSION_APPROVED", actorName: "Mai Lee", reason: "SEPARATION_OF_DUTIES: own version" }),
    ]);
    expect(admin).toHaveLength(maker.length + 1);
  });

  it("AC-HIST-02.2 shows denied attempts to an org admin who holds no campaign role", async () => {
    const res = await setup(as(users.olivia, "org_admin")).get(`/api/versions/${V3}/history`);
    expect(res.status).toBe(200);
    expect((await res.json()).some((e: { outcome: string }) => e.outcome === "denied")).toBe(true);
  });

  it("lists every step of the version in order with actor, Singapore time and readable ids", async () => {
    const res = await setup(as(users.an)).get(`/api/versions/${V3}/history`);
    expect(res.status).toBe(200);
    const events = await res.json();
    expect(events.map((e: { action: string }) => e.action)).toEqual([
      "VERSION_UPLOADED",
      "VERSION_SUBMITTED",
      "RUN_FAILED",
      "SCORING_RETRIED",
      "RUN_SUCCEEDED",
      "CHECK_OVERRIDDEN",
      "VERSION_APPROVED",
      "VERSION_APPROVED",
      "VERSION_RELEASED",
    ]);
    for (const e of events) expect(AuditEventSchema.safeParse(e).success, e.action).toBe(true);
    expect(events[0]).toMatchObject({ atSgt: "2026-12-01 10:00:00 SGT", displayRef: "AS-101 v3", actorName: "Mai Lee", fileSha256: HASH });
    expect(events[2]).toMatchObject({ actorId: "system", actorName: "System", actorRoles: ["system"], runId: "run-1" });
    expect(events.at(-1)).toMatchObject({ releaseId: "rel-1", detail: { releaseRef: "REL-021" } });
  });

  it("answers NOT_FOUND to a person outside the campaign and for an unknown version", async () => {
    for (const path of [`/api/versions/${V3}/history`, "/api/versions/0193a000-0000-7000-8000-00000000ffff/history"]) {
      const res = await setup(as(users.outsider)).get(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found.", requestId: "req-00000077" });
    }
  });

  it("answers NOT_FOUND while history.enabled is off, and FORBIDDEN when nobody is signed in", async () => {
    expect((await setup(as(users.an), false).get(`/api/versions/${V3}/history`)).status).toBe(404);
    expect((await setup(null).get(`/api/versions/${V3}/history`)).status).toBe(403);
  });

  it("closes the store after each request, also when it answers an error", async () => {
    await setup(as(users.an)).get(`/api/versions/${V3}/history`);
    await setup(as(users.outsider)).get(`/api/versions/${V3}/history`);
    expect(memory.closed).toBe(2);
  });
});

// ------------------------------------------------------------------ FR-HIST-03

describe("FR-HIST-03 campaign activity", () => {
  const activity = (q = "") => `/api/campaigns/${CAMPAIGN}/activity${q}`;

  it("AC-HIST-03.1 lists only denied rows, newest first, when an Admin filters by outcome denied", async () => {
    memory.rows.push(
      { ...memory.rows[6]!, id: 100, at: "2026-12-02T01:00:00.000Z", eventId: "evt-100" },
      { ...memory.rows[6]!, id: 101, at: "2026-12-01T01:00:00.000Z", eventId: "evt-101", action: "ACTIVITY_VIEW" },
    );
    const res = await setup(as(users.an)).get(activity("?outcome=denied"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(PagedAuditEventsResponseSchema.safeParse(body).success).toBe(true);
    expect(body.items.map((e: { outcome: string }) => e.outcome)).toEqual(["denied", "denied", "denied"]);
    expect(body.items.map((e: { at: string }) => e.at)).toEqual(["2026-12-02T01:00:00.000Z", "2026-12-01T03:01:00.000Z", "2026-12-01T01:00:00.000Z"]);
    expect(body).toMatchObject({ total: 3, page: 1, pageSize: 50 });
  });

  it("AC-HIST-03.1 filters by actor, action, asset and date range, and pages the result", async () => {
    const get = async (q: string) => (await (await setup(as(users.an)).get(activity(q))).json()) as { items: { action: string; actorId: string }[]; total: number };
    expect((await get(`?actorId=${users.dung}`)).items.every((e) => e.actorId === users.dung)).toBe(true);
    expect((await get("?action=run_")).items.map((e) => e.action)).toEqual(["RUN_SUCCEEDED", "RUN_FAILED"]);
    expect((await get("?from=2026-12-01T04:00:00Z&to=2026-12-01T23:59:59Z")).items.map((e) => e.action)).toEqual(["VERSION_RELEASED", "RELEASE_BLOCKED"]);
    expect((await get(`?assetId=${ASSET}`)).total).toBe(10);
    const page2 = await get("?pageSize=10&page=2");
    expect(page2).toMatchObject({ total: 11, page: 2, pageSize: 10 });
    expect(page2.items.map((e) => e.action)).toEqual(["CAMPAIGN_CREATED"]);
  });

  it("AC-HIST-03.1 lets an org admin read the activity without a campaign role", async () => {
    expect((await setup(as(users.olivia, "org_admin")).get(activity())).status).toBe(200);
  });

  it("refuses a Maker or a Checker with FORBIDDEN and records the denied attempt", async () => {
    for (const who of [users.mai, users.dung]) {
      const res = await setup(as(who)).get(activity());
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("FORBIDDEN");
    }
    expect(memory.refusals).toEqual([
      expect.objectContaining({ action: "ACTIVITY_VIEW", outcome: "denied", campaignId: CAMPAIGN, requestId: "req-00000077", actor: { userId: users.mai, roles: ["maker"] } }),
      expect.objectContaining({ action: "ACTIVITY_VIEW", outcome: "denied", actor: { userId: users.dung, roles: ["checker"] } }),
    ]);
  });

  it("answers NOT_FOUND to a person outside the campaign, without recording anything", async () => {
    expect((await setup(as(users.outsider)).get(activity())).status).toBe(404);
    expect((await setup(as(users.an)).get("/api/campaigns/0193a000-0000-7000-8000-00000000ffff/activity")).status).toBe(404);
    expect(memory.refusals).toEqual([]);
  });

  it("refuses a page size outside 10 to 100 and an outcome that does not exist", async () => {
    for (const q of ["?pageSize=5", "?pageSize=101", "?outcome=maybe", "?page=0"]) expect((await setup(as(users.an)).get(activity(q))).status, q).toBe(400);
  });
});

// ------------------------------------------------------------------ SQL of the real store

describe("FR-HIST-03 activity SQL", () => {
  it("AC-HIST-03.1 sends the outcome filter, newest-first order and the page as SQL", async () => {
    const { drizzleHistoryStore } = await vi.importActual<typeof import("./store.js")>("./store.js");
    const sent: { text: string; params: unknown[] }[] = [];
    const client = {
      async query(q: string | { text: string }, params: unknown[] = []) {
        sent.push({ text: typeof q === "string" ? q : q.text, params });
        return { rows: [], fields: [], rowCount: 0, command: "SELECT" };
      },
    };
    const store = drizzleHistoryStore(drizzle({ client: client as never, schema }) as unknown as Db);
    await store.campaignEvents(CAMPAIGN, { outcome: "denied", action: "release_", page: 3, pageSize: 20 });

    const [list, total] = sent;
    expect(list!.text).toMatch(/"audit_event"\."campaign_id" = \$1/);
    expect(list!.text).toMatch(/position\(\$2 in "audit_event"\."action"\) > 0/);
    expect(list!.text).toMatch(/"audit_event"\."outcome" = \$3/);
    expect(list!.text).toMatch(/order by "audit_event"\."at" desc, "audit_event"\."id" desc limit \$4 offset \$5/);
    expect(list!.params).toEqual([CAMPAIGN, "RELEASE_", "denied", 20, 40]);
    expect(total!.text).toMatch(/^select count\(\*\) from "audit_event" where/);
  });

  it("selects the time as ISO UTC and joins the actor, the version and its asset", async () => {
    const { drizzleHistoryStore } = await vi.importActual<typeof import("./store.js")>("./store.js");
    const sent: string[] = [];
    const client = { query: async (q: string | { text: string }) => (sent.push(typeof q === "string" ? q : q.text), { rows: [], fields: [] }) };
    await drizzleHistoryStore(drizzle({ client: client as never, schema }) as unknown as Db).versionEvents(V3);
    expect(sent[0]).toContain(`to_char("audit_event"."at" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);
    expect(sent[0]).toMatch(/left join "user" on "user"\."id" = "audit_event"\."actor_id"/);
    expect(sent[0]).toMatch(/left join "asset" on "asset"\."id" = coalesce\("audit_event"\."asset_id", "asset_version"\."asset_id"\)/);
    expect(sent[0]).toMatch(/order by "audit_event"\."at" asc, "audit_event"\."id" asc$/);
  });
});
