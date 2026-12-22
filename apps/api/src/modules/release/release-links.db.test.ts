// Owner: M4 (Ownership.md). The way back to a release and the packs a version was scored with (bug report
// items 2 and 12; UX-UI.md SCR-10, SCR-15). Runs against a Postgres with the migrations applied
// (CI_DATABASE_URL, the gatekeeper's `ci` branch); every test runs in a transaction that is rolled back.
// Fictional @example.com people only (ADR-022).
import { sql } from "drizzle-orm";
import { createDb, uuidv7, type Db } from "@bcai/db";
import { afterAll, describe, expect, it } from "vitest";
import { versionDetail } from "../assets/data.js";
import { drizzleReleaseStore } from "./store.js";

const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;
const HASH = "a".repeat(64);
/** Digits only, as the display-id patterns of the contract require; unique enough for a rolled-back test. */
const digits = (uuid: string) => String(parseInt(uuid.replace(/-/g, "").slice(-11), 16));

interface Seed {
  users: { mai: string; dung: string; an: string; olivia: string };
  campaign: string;
  version: string;
  pack: string;
  packCode: string;
  release: string;
}

async function seed(db: Db): Promise<Seed> {
  const users = { mai: uuidv7(), dung: uuidv7(), an: uuidv7(), olivia: uuidv7() };
  const campaign = uuidv7();
  const asset = uuidv7();
  const version = uuidv7();
  const approval = uuidv7();
  const pack = uuidv7();
  const release = uuidv7();
  const tag = campaign.slice(-12);
  const packCode = `NF-PACK-TEST-${tag}`;
  for (const [name, uid] of Object.entries(users))
    await db.execute(sql`insert into "user"(id, name, email, display_name) values (${uid}, ${name}, ${`${name}-${tag}@example.com`}, ${name})`);
  await db.execute(sql`update "user" set org_role = 'org_admin' where id = ${users.olivia}`);
  const { mai, dung, an } = users;
  await db.execute(sql`insert into campaign(id, name, owner_id, ends_at, created_by) values (${campaign}, ${`Q1 ${tag}`}, ${an}, now() + interval '30 days', ${an})`);
  await db.execute(sql`insert into campaign_member(campaign_id, user_id, role, granted_by) values
    (${campaign}, ${mai}, 'maker', ${an}), (${campaign}, ${dung}, 'checker', ${an}), (${campaign}, ${an}, 'admin', ${an})`);
  await db.execute(sql`insert into asset(id, campaign_id, name, created_by) values (${asset}, ${campaign}, 'Standee', ${mai})`);
  await db.execute(sql`insert into asset_version(id, asset_id, version_no, status, r2_key, sha256, original_name, mime, size_bytes, page_count, prepared_by)
    values (${version}, ${asset}, 1, 'in_review', ${`versions/${version}`}, ${HASH}, 'standee.pdf', 'application/pdf', 100, 1, ${mai})`);
  await db.execute(sql`insert into rule_pack(id, code, version, channels, valid_from, status) values (${pack}, ${packCode}, '1.0.1', '{print}', now(), 'published')`);
  for (const checkType of ["logo", "brand", "mas"] as const) {
    const runId = uuidv7();
    await db.execute(sql`insert into check_run(id, display_id, version_id, check_type, round, status, pack_id, settled_at)
      values (${runId}, ${`RUN-9${digits(runId)}`}, ${version}, ${checkType}, 1, 'succeeded', ${pack}, now())`);
    await db.execute(sql`insert into check_result(id, run_id, version_id, check_type, model_score, final_score, band, gates_applied, reason, uncertainty, model_id, prompt_version, schema_version, raw_ref)
      values (${uuidv7()}, ${runId}, ${version}, ${checkType}, 95, 95, 'pass', '{}', 'Seeded passing check', 'low', 'gemini-3.5-flash-lite', '1.0.0', '1.0.0', ${`raw/${runId}`})`);
  }
  await db.execute(sql`insert into decision(id, display_id, version_id, kind, actor_role, actor_id, idempotency_key)
    values (${approval}, ${`APR-9${digits(approval)}`}, ${version}, 'approve', 'checker', ${dung}, ${`apr-${tag}`})`);
  await db.execute(sql`update asset_version set status = 'approved' where id = ${version}`);
  await db.execute(sql`insert into release(id, display_id, version_id, approval_id, pack_ids, sha256, released_by, manifest)
    values (${release}, ${`REL-T${release.slice(-8)}`}, ${version}, ${approval}, ${`{${pack}}`}::uuid[], ${HASH}, ${an}, '{}')`);
  return { users, campaign, version, pack, packCode, release };
}

class Rollback extends Error {}

async function inRolledBackTx(db: Db, body: (tx: Db, s: Seed) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await body(tx as unknown as Db, await seed(tx as unknown as Db));
      throw new Rollback();
    });
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
}

describe.skipIf(!url)("release links and version packs (database)", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  it("FR-SCORE-06 the version detail names a revoked pack by code, version and status", async () => {
    await inRolledBackTx(db, async (tx, s) => {
      await tx.execute(sql`update rule_pack set status = 'revoked', revoked_reason = 'Missing a print rule.' where id = ${s.pack}`);
      const detail = await versionDetail(tx, { userId: s.users.mai, orgRole: "member" }, s.version);
      expect(detail.packs).toEqual([{ id: s.pack, code: s.packCode, version: "1.0.1", status: "revoked" }]);
    });
  }, 30_000);

  it("FR-REL-04 the version detail gives the release of a released version", async () => {
    await inRolledBackTx(db, async (tx, s) => {
      const detail = await versionDetail(tx, { userId: s.users.an, orgRole: "member" }, s.version);
      expect(detail.releaseId).toBe(s.release);
    });
  }, 30_000);

  it("FR-REL-04 the Released list shows a campaign admin and an org admin their releases, and a maker none", async () => {
    await inRolledBackTx(db, async (tx, s) => {
      const store = drizzleReleaseStore(tx);
      const mine = (rows: Awaited<ReturnType<typeof store.releases>>) => rows.filter((r) => r.campaignId === s.campaign);
      const forAdmin = mine(await store.releases({ userId: s.users.an, orgRole: "member" }));
      expect(forAdmin).toEqual([expect.objectContaining({ id: s.release, versionId: s.version, versionNo: 1, assetName: "Standee", releasedByName: "an" })]);
      expect(forAdmin[0]!.displayId).toMatch(/^REL-/);
      expect(mine(await store.releases({ userId: s.users.olivia, orgRole: "org_admin" }))).toHaveLength(1);
      expect(mine(await store.releases({ userId: s.users.mai, orgRole: "member" }))).toEqual([]);
    });
  }, 30_000);
});
