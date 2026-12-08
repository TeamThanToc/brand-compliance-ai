// Owner: M4 (Ownership.md). Tests of recordEvent() and withEvent() (FR-HIST-01).
// They run the production driver (drizzle-orm/neon-serverless) on a fake client that keeps the
// statements of each transaction and applies them only on COMMIT, so "same transaction" and
// "nothing on failure" are checked on the SQL the app really sends. The append-only grants and
// triggers are database tests on the Neon branch (Ownership.md §5, leader).
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { schema, type Db } from "@bcai/db";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps, AppEnv, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { AuditEventError, SYSTEM_ACTOR, auditContext, recordEvent, recordRefusal, withEvent, type AuditContext } from "./record.js";
import { AUDIT_ACTIONS, REQUIRED_IDS, type AuditIdField } from "../../../../../packages/domain/src/history/index.js";

type Row = Record<string, unknown>;
interface Statement {
  sql: string;
  /** Column → value, for inserts into audit_event. */
  row?: Row;
}

/** A Postgres stand-in: statements between BEGIN and COMMIT are applied together, ROLLBACK drops them. */
function fakeDatabase() {
  const committed: Statement[] = [];
  const transactions: string[][] = [];
  let open: Statement[] | null = null;

  const auditRow = (text: string, params: unknown[]): Row => {
    const [, cols = "", vals = ""] = /^insert into "audit_event" \((.+?)\) values \((.+)\)$/i.exec(text) ?? [];
    const names = cols.split(",").map((c) => c.trim().replace(/"/g, ""));
    const values = vals.split(",").map((v) => v.trim());
    const row: Row = {};
    names.forEach((n, i) => {
      const v = values[i] ?? "";
      if (v.startsWith("$")) row[n] = params[Number(v.slice(1)) - 1];
    });
    return row;
  };

  const client = {
    async query(q: string | { text: string }, params: unknown[] = []) {
      const text = (typeof q === "string" ? q : q.text).trim();
      if (/^begin\b/i.test(text)) {
        open = [];
        transactions.push(["begin"]);
      } else if (/^commit\b/i.test(text)) {
        committed.push(...(open ?? []));
        open = null;
        transactions.at(-1)!.push("commit");
      } else if (/^rollback\b/i.test(text)) {
        open = null;
        transactions.at(-1)!.push("rollback");
      } else {
        const st: Statement = /^insert into "audit_event"/i.test(text) ? { sql: text, row: auditRow(text, params) } : { sql: text };
        if (open) {
          open.push(st);
          transactions.at(-1)!.push(st.row ? "insert audit_event" : text);
        } else committed.push(st);
      }
      return { rows: [], fields: [], rowCount: 1, command: "", rowAsArray: false };
    },
  };

  const db = drizzle({ client: client as never, schema }) as unknown as Db;
  const events = () => committed.flatMap((s) => (s.row ? [s.row] : []));
  return { db, committed, events, transactions };
}

const APPROVE = sql`update asset_version set status = 'approved' where id = 'ver_101_3'`;
const ctx: AuditContext = { actor: { userId: "usr_chen", roles: ["checker"] }, requestId: "req-00000042" };
const ids = { campaignId: "cmp_q1", assetId: "ast_101", versionId: "ver_101_3" };

describe("FR-HIST-01 recordEvent() writes history in the same transaction", () => {
  it("AC-HIST-01.1 writes exactly one row with the action and its ids when the action succeeds", async () => {
    const { db, events, transactions, committed } = fakeDatabase();
    const value = await withEvent(db, ctx, { action: "VERSION_APPROVED", ...ids, packRef: "NF-PACK-SG-DIGITAL@1.0.0" }, async (tx) => {
      await tx.execute(APPROVE);
      return { decisionId: "dec_4" };
    }, (v) => ({ decisionId: v.decisionId }));

    expect(value).toEqual({ decisionId: "dec_4" });
    expect(transactions).toEqual([["begin", expect.stringContaining("update asset_version"), "insert audit_event", "commit"]]);
    expect(committed).toHaveLength(2);
    expect(events()).toEqual([
      expect.objectContaining({
        action: "VERSION_APPROVED",
        outcome: "ok",
        actor_id: "usr_chen",
        campaign_id: "cmp_q1",
        asset_id: "ast_101",
        version_id: "ver_101_3",
        decision_id: "dec_4",
        pack_ref: "NF-PACK-SG-DIGITAL@1.0.0",
        request_id: "req-00000042",
        event_id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7/),
      }),
    ]);
  });

  it("AC-HIST-01.1 writes no row when the action fails", async () => {
    const { db, events, transactions, committed } = fakeDatabase();
    for (const error of [new ApiFailure("INVALID_TRANSITION"), new ApiFailure("STALE_VERSION"), new Error("connection reset")]) {
      await expect(
        withEvent(db, ctx, { action: "VERSION_APPROVED", ...ids }, async (tx) => {
          await tx.execute(APPROVE);
          throw error;
        }),
      ).rejects.toBe(error);
    }
    expect(committed).toEqual([]);
    expect(events()).toEqual([]);
    expect(transactions.every((t) => t.at(-1) === "rollback" && !t.includes("insert audit_event"))).toBe(true);
  });

  it("AC-HIST-01.1 rolls the action back when its history row breaks a rule", async () => {
    const { db, committed, transactions } = fakeDatabase();
    // A version action without its version id (NF-OP-10).
    await expect(
      withEvent(db, ctx, { action: "VERSION_APPROVED", campaignId: "cmp_q1" }, async (tx) => {
        await tx.execute(APPROVE);
      }),
    ).rejects.toBeInstanceOf(AuditEventError);
    expect(committed).toEqual([]);
    expect(transactions).toEqual([["begin", expect.stringContaining("update asset_version"), "rollback"]]);
  });

  it("AC-HIST-01.1 records a denied attempt in its own transaction and keeps the action undone", async () => {
    const { db, events, transactions } = fakeDatabase();
    const refusal = new ApiFailure("SEPARATION_OF_DUTIES");
    await expect(
      withEvent(db, ctx, { action: "VERSION_APPROVED", ...ids, detail: { kind: "approve" } }, async () => {
        throw refusal;
      }),
    ).rejects.toBe(refusal);

    expect(transactions).toEqual([["begin", "rollback"], ["begin", "insert audit_event", "commit"]]);
    expect(events()).toEqual([
      expect.objectContaining({
        action: "VERSION_APPROVED",
        outcome: "denied",
        reason: "SEPARATION_OF_DUTIES: You cannot act on your own work.",
        version_id: "ver_101_3",
      }),
    ]);
    expect(JSON.parse(events()[0]!.detail as string)).toEqual({ kind: "approve", errorCode: "SEPARATION_OF_DUTIES" });
  });

  it("AC-HIST-01.1 records a blocked release with outcome blocked and a forbidden one as denied", async () => {
    const { db, events } = fakeDatabase();
    await expect(withEvent(db, ctx, { action: "VERSION_RELEASED", ...ids }, async () => { throw new ApiFailure("GATE_BLOCKED", "G3: a newer version exists."); })).rejects.toThrow();
    await expect(withEvent(db, ctx, { action: "VERSION_RELEASED", ...ids }, async () => { throw new ApiFailure("FORBIDDEN"); })).rejects.toThrow();
    expect(events().map((e) => [e.outcome, e.reason])).toEqual([
      ["blocked", "GATE_BLOCKED: G3: a newer version exists."],
      ["denied", "FORBIDDEN: You do not have access to this action."],
    ]);
  });

  it("AC-HIST-01.1 writes one row through recordEvent() and recordRefusal() directly", async () => {
    const { db, events } = fakeDatabase();
    await db.transaction(async (tx) => {
      await recordEvent(tx, { actor: SYSTEM_ACTOR, requestId: "req-worker-7" }, { action: "RUN_SUCCEEDED", ...ids, runId: "run_9", fileSha256: "b".repeat(64) });
    });
    await recordRefusal(db, ctx, { action: "ACTIVITY_VIEW", outcome: "denied", reason: "FORBIDDEN: not an admin", campaignId: "cmp_q1" });
    expect(events()).toEqual([
      expect.objectContaining({ action: "RUN_SUCCEEDED", actor_id: null, run_id: "run_9", file_sha256: "b".repeat(64) }),
      expect.objectContaining({ action: "ACTIVITY_VIEW", outcome: "denied", campaign_id: "cmp_q1", version_id: null }),
    ]);
  });
});

describe("FR-HIST-01 auditContext()", () => {
  function call(session: Session | null, roles: Parameters<typeof auditContext>[1]) {
    const deps: AppDeps = {
      version: "test",
      now: () => new Date("2026-12-07T10:00:00.000Z"),
      resolveSession: async () => session,
      probes: { database: vi.fn(), r2: vi.fn(), llmProvider: vi.fn(async () => ({})) },
      flags: { isEnabled: async () => true },
      logSink: () => undefined,
      newRequestId: () => "req-00000099",
    };
    const extra = new Hono<AppEnv>();
    extra.get("/api/test/ctx", (c) => c.json(auditContext(c, roles)));
    return createApp(deps, [extra]).request("/api/test/ctx");
  }

  it("AC-HIST-01.1 takes the actor from the session and the request id from the request", async () => {
    const res = await call({ userId: "usr_ana", orgRole: "org_admin" }, ["admin"]);
    expect(await res.json()).toEqual({ actor: { userId: "usr_ana", roles: ["admin", "org_admin"] }, requestId: "req-00000099" });
  });

  it("refuses to build a context without a signed-in person", async () => {
    const res = await call(null, []);
    expect(res.status).toBe(500);
  });
});

// ------------------------------------------------------------------ every action of FR-HIST-01

const SAMPLE: Record<AuditIdField, string> = {
  campaignId: "cmp_q1",
  assetId: "ast_101",
  versionId: "ver_101_3",
  fileSha256: "d".repeat(64),
  runId: "run_9",
  packRef: "NF-PACK-SG-PRINT@1.0.0",
  decisionId: "dec_4",
  releaseId: "rel_1",
};
const COLUMN: Record<AuditIdField, string> = {
  campaignId: "campaign_id",
  assetId: "asset_id",
  versionId: "version_id",
  fileSha256: "file_sha256",
  runId: "run_id",
  packRef: "pack_ref",
  decisionId: "decision_id",
  releaseId: "release_id",
};
/** FR-HIST-01 "Actions recorded" (AUDIT_ACTIONS), each with the ids its row must carry (REQUIRED_IDS). */
const ACTIONS = AUDIT_ACTIONS.map((action) => ({ action, fields: REQUIRED_IDS[action] ?? [] }));
const ACTION_STATEMENT = sql`update asset_version set caption = 'changed' where id = 'ver_101_3'`;

describe("FR-HIST-01 every recorded action", () => {
  it("covers every action of the catalogue, each listed once", () => {
    expect(new Set(ACTIONS.map((a) => a.action)).size).toBe(AUDIT_ACTIONS.length);
    for (const a of Object.keys(REQUIRED_IDS)) expect(AUDIT_ACTIONS).toContain(a);
  });

  it.each(ACTIONS)("AC-HIST-01.1 $action writes exactly one row with its ids in the action's transaction", async ({ action, fields }) => {
    const { db, events, transactions } = fakeDatabase();
    const input = Object.fromEntries(fields.map((f) => [f, SAMPLE[f]]));
    await withEvent(db, ctx, { action, ...input }, async (tx) => {
      await tx.execute(ACTION_STATEMENT);
    });
    expect(transactions).toEqual([["begin", expect.stringContaining("update asset_version"), "insert audit_event", "commit"]]);
    const rows = events();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action, outcome: "ok", request_id: ctx.requestId, actor_id: "usr_chen" });
    for (const f of fields) expect(rows[0]![COLUMN[f]], `${action}.${f}`).toBe(SAMPLE[f]);
  });

  it.each(ACTIONS)("AC-HIST-01.1 $action writes no row when the action fails", async ({ action, fields }) => {
    const { db, committed, transactions } = fakeDatabase();
    const input = Object.fromEntries(fields.map((f) => [f, SAMPLE[f]]));
    const failure = new ApiFailure("INVALID_TRANSITION");
    await expect(
      withEvent(db, ctx, { action, ...input }, async (tx) => {
        await tx.execute(ACTION_STATEMENT);
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(committed).toEqual([]);
    expect(transactions).toEqual([["begin", expect.stringContaining("update asset_version"), "rollback"]]);
  });

  it.each(ACTIONS.filter((a) => a.fields.length > 0))("AC-HIST-01.1 $action rolls the action back when a required id is missing", async ({ action, fields }) => {
    for (const dropped of fields) {
      const { db, committed } = fakeDatabase();
      const input = Object.fromEntries(fields.filter((f) => f !== dropped).map((f) => [f, SAMPLE[f]]));
      await expect(
        withEvent(db, ctx, { action, ...input }, async (tx) => {
          await tx.execute(ACTION_STATEMENT);
        }),
      ).rejects.toBeInstanceOf(AuditEventError);
      expect(committed, `${action} without ${dropped}`).toEqual([]);
    }
  });
});
