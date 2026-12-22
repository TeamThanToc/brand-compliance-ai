// Owner: M4 (Ownership.md). Database tests of migration 0003_release_gates_lock (FR-REL-02, FR-REL-06,
// FR-REL-07; Data.md §4). They need a Postgres with the migrations applied: the gatekeeper's `ci`
// branch through CI_DATABASE_URL (QA-Testing.md §2, "Database" layer). Without it they do not run.
// Every row uses fresh ids and @example.com emails (ADR-022). The concurrent-release test commits its
// rows (two connections must see them); every other test runs in a transaction that is rolled back.
import { sql, type SQL } from "drizzle-orm";
import { createDb, uuidv7, type Db } from "@bcai/db";
import { afterAll, describe, expect, it } from "vitest";

// apps/api is typed for Workers (no Node types); the tests themselves run in Node under Vitest.
const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;
const HASH = "a".repeat(64);

type Exec = Pick<Db, "execute" | "transaction">;

interface Seed {
  users: { mai: string; dung: string; an: string; bao: string };
  campaign: string;
  asset: string;
  version: string;
  approval: string;
  pack: string;
}

async function seed(db: Exec): Promise<Seed> {
  const s: Seed = {
    users: { mai: uuidv7(), dung: uuidv7(), an: uuidv7(), bao: uuidv7() },
    campaign: uuidv7(),
    asset: uuidv7(),
    version: uuidv7(),
    approval: uuidv7(),
    pack: uuidv7(),
  };
  const tag = s.campaign.slice(-12);
  for (const [name, uid] of Object.entries(s.users))
    await db.execute(sql`insert into "user"(id, name, email, display_name) values (${uid}, ${name}, ${`${name}-${tag}@example.com`}, ${name})`);
  const { mai, dung, an, bao } = s.users;
  await db.execute(sql`insert into campaign(id, name, owner_id, ends_at, created_by) values (${s.campaign}, ${`Q1 ${tag}`}, ${an}, now() + interval '30 days', ${an})`);
  await db.execute(sql`insert into campaign_member(campaign_id, user_id, role, granted_by) values
    (${s.campaign}, ${mai}, 'maker', ${an}), (${s.campaign}, ${dung}, 'checker', ${an}), (${s.campaign}, ${an}, 'admin', ${an}), (${s.campaign}, ${bao}, 'checker', ${an})`);
  await db.execute(sql`insert into asset(id, campaign_id, name, created_by) values (${s.asset}, ${s.campaign}, 'Standee', ${mai})`);
  await db.execute(sql`insert into asset_version(id, asset_id, version_no, status, r2_key, sha256, original_name, mime, size_bytes, page_count, prepared_by)
    values (${s.version}, ${s.asset}, 1, 'in_review', ${`versions/${s.version}`}, ${HASH}, 'standee.pdf', 'application/pdf', 100, 1, ${mai})`);
  await db.execute(sql`insert into rule_pack(id, code, version, channels, valid_from, status) values (${s.pack}, ${`NF-PACK-TEST-${tag}`}, '1.0.0', '{print}', now(), 'published')`);
  for (const checkType of ["logo", "brand", "mas"] as const) {
    const runId = uuidv7();
    await db.execute(sql`insert into check_run(id, display_id, version_id, check_type, round, status, pack_id, settled_at)
      values (${runId}, ${`RUN-${checkType[0]}-${tag}-${runId.slice(-6)}`}, ${s.version}, ${checkType}, 1, 'succeeded', ${s.pack}, now())`);
    await db.execute(sql`insert into check_result(id, run_id, version_id, check_type, model_score, final_score, band, gates_applied, reason, uncertainty, model_id, prompt_version, schema_version, raw_ref)
      values (${uuidv7()}, ${runId}, ${s.version}, ${checkType}, 95, 95, 'pass', '{}', 'Seeded passing check', 'low', 'gemini-3.5-flash-lite', '1.0.0', '1.0.0', ${`raw/${runId}`})`);
  }
  await db.execute(sql`insert into decision(id, display_id, version_id, kind, actor_role, actor_id, idempotency_key)
    values (${s.approval}, ${`APR-T${tag}`}, ${s.version}, 'approve', 'checker', ${dung}, ${`apr-${tag}`})`);
  await db.execute(sql`update asset_version set status = 'approved' where id = ${s.version}`);
  return s;
}

const releaseRow = (s: Seed, extra: { approval?: string; packs?: string[]; sha?: string } = {}): SQL => {
  const id = uuidv7();
  const packs = `{${(extra.packs ?? [s.pack]).join(",")}}`;
  return sql`insert into release(id, display_id, version_id, approval_id, pack_ids, sha256, released_by, manifest)
    values (${id}, ${`REL-T${id.slice(-8)}`}, ${s.version}, ${extra.approval ?? s.approval}, ${packs}::uuid[], ${extra.sha ?? HASH}, ${s.users.an}, '{}')`;
};

class Rollback extends Error {}

/** Seeds, runs `body` and rolls everything back. */
async function inRolledBackTx(db: Db, body: (tx: Exec, s: Seed) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await body(tx, await seed(tx));
      throw new Rollback();
    });
    throw new Error("expected Rollback");
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
}

function unwrapError(err: unknown): string {
  const parts: string[] = [];
  for (let cur = err; cur && typeof cur === "object"; cur = (cur as { cause?: unknown }).cause) {
    if ("message" in cur && typeof (cur as { message: unknown }).message === "string") {
      parts.push((cur as { message: string }).message);
    }
  }
  return parts.join(" | ") || String(err);
}

/** The statements, run in order, fail with a message matching `re`; a savepoint keeps the transaction usable. */
async function refused(tx: Exec, stmt: SQL | SQL[], re: RegExp) {
  const stmts = Array.isArray(stmt) ? stmt : [stmt];
  let caught: unknown;
  try {
    await tx.transaction(async (sp) => {
      for (const st of stmts) await sp.execute(st);
    });
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeDefined();
  expect(unwrapError(caught)).toMatch(re);
}

async function accepted(tx: Exec, stmt: SQL) {
  await tx.transaction((sp) => sp.execute(stmt));
}

describe.skipIf(!url)("FR-REL database rules (migration 0003_release_gates_lock)", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  it("AC-REL-02.2 lets exactly one of two release requests for the same version at the same moment succeed", async () => {
    const s = await db.transaction((tx) => seed(tx));
    try {
      const results = await Promise.allSettled([db.transaction((tx) => tx.execute(releaseRow(s))), db.transaction((tx) => tx.execute(releaseRow(s)))]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      const count = await db.execute(sql`select count(*)::int as n from release where version_id = ${s.version}`);
      expect((count.rows[0] as { n: number }).n).toBe(1);
    } finally {
      const uids = Object.values(s.users);
      await db.execute(sql`delete from release where version_id = ${s.version}`);
      await db.execute(sql`delete from decision where version_id = ${s.version}`);
      await db.execute(sql`delete from check_result where version_id = ${s.version}`);
      await db.execute(sql`delete from check_run where version_id = ${s.version}`);
      await db.execute(sql`delete from asset_version where id = ${s.version}`);
      await db.execute(sql`delete from asset where id = ${s.asset}`);
      await db.execute(sql`delete from campaign_member where campaign_id = ${s.campaign}`);
      await db.execute(sql`delete from campaign where id = ${s.campaign}`);
      await db.execute(sql`delete from rule_pack where id = ${s.pack}`);
      for (const uid of uids) await db.execute(sql`delete from "user" where id = ${uid}`);
    }
  });

  it("refuses a release when a gate expressible in SQL fails", async () => {
    await inRolledBackTx(db, async (tx, s) => {
      await refused(tx, [sql`update asset_version set status = 'in_review' where id = ${s.version}`, releaseRow(s)], /GATE_BLOCKED: gate 1/);
      await tx.execute(sql`insert into asset_version(id, asset_id, version_no, status, r2_key, sha256, original_name, mime, size_bytes, page_count, prepared_by)
        values (${uuidv7()}, ${s.asset}, 2, 'draft', 'k2', ${HASH}, 'v2.pdf', 'application/pdf', 100, 1, ${s.users.mai})`);
      await refused(tx, releaseRow(s), /GATE_BLOCKED: gate 2, v2 exists/);
    });
    await inRolledBackTx(db, async (tx, s) => {
      await tx.execute(sql`update campaign set ends_at = now() - interval '1 day' where id = ${s.campaign}`);
      await refused(tx, releaseRow(s), /GATE_BLOCKED: gate 4/);
    });
    await inRolledBackTx(db, async (tx, s) => {
      const revoked = uuidv7();
      await tx.execute(sql`insert into rule_pack(id, code, version, channels, valid_from, status, revoked_reason) values (${revoked}, ${`NF-REVOKED-${revoked.slice(-8)}`}, '1.0.0', '{web}', now(), 'revoked', 'test')`);
      await refused(tx, releaseRow(s, { packs: [s.pack, revoked] }), /GATE_BLOCKED: gate 5/);
      await refused(tx, releaseRow(s, { sha: "b".repeat(64) }), /release hash differs/);
      await refused(tx, releaseRow(s, { approval: uuidv7() }), /is not an approval/);
      await accepted(tx, releaseRow(s));
    });
  }, 30_000); // many round trips to the Neon branch; the 5 s default is too short from a laptop

  it("AC-REL-06.1 refuses a decision, a run or an edit inserted directly in SQL on a released version", async () => {
    await inRolledBackTx(db, async (tx, s) => {
      await tx.execute(releaseRow(s));
      await tx.execute(sql`update asset_version set status = 'released' where id = ${s.version}`);
      await refused(tx, sql`update asset_version set caption = 'edited' where id = ${s.version}`, /INVALID_TRANSITION: version .* is released and locked/);
      await refused(tx, sql`update asset_version set status = 'approved' where id = ${s.version}`, /released and locked/);
      await refused(
        tx,
        sql`insert into decision(id, display_id, version_id, kind, actor_role, actor_id, idempotency_key) values (${uuidv7()}, ${`APR-L${s.version.slice(-8)}`}, ${s.version}, 'approve', 'checker', ${s.users.bao}, ${uuidv7()})`,
        /no decision may be added/,
      );
      await refused(tx, sql`insert into check_run(id, version_id, check_type) values (${uuidv7()}, ${s.version}, 'logo')`, /no check_run may be added/);
    });
  });

  it("refuses an Admin reject of an approved version that breaks FR-REL-07", async () => {
    await inRolledBackTx(db, async (tx, s) => {
      const reject = (actor: string, role: "admin" | "checker", comment: string | null) =>
        sql`insert into decision(id, display_id, version_id, kind, actor_role, actor_id, idempotency_key, comment)
          values (${uuidv7()}, ${`DEC-R${uuidv7().slice(-8)}`}, ${s.version}, 'reject', ${role}, ${actor}, ${uuidv7()}, ${comment})`;
      await refused(tx, reject(s.users.dung, "checker", "Legal asked for new wording."), /INVALID_TRANSITION: an approved version is rejected by an Admin only/);
      await refused(tx, reject(s.users.bao, "admin", "Legal asked for new wording."), /FORBIDDEN/);
      await refused(tx, reject(s.users.an, "admin", "  short  "), /VALIDATION_FAILED/);
      await tx.execute(sql`insert into campaign_member(campaign_id, user_id, role, granted_by) values (${s.campaign}, ${s.users.mai}, 'admin', ${s.users.an})`);
      await refused(tx, reject(s.users.mai, "admin", "Legal asked for new wording."), /SEPARATION_OF_DUTIES|You prepared this version/);
      await accepted(tx, reject(s.users.an, "admin", "Legal asked for new wording."));
    });
  });
});
