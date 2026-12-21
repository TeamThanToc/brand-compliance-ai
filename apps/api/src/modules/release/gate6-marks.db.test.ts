// Owner: M4 (Ownership.md). Release gate 6 reads the allowed marks Check 01 relied on (FR-REL-02; Data.md
// `check_result.marks_relied_on`, migration 0006; bug report item 6). A result written before the column
// existed (null) counts every allowed mark given to Check 01: same campaign, the version's channel, added
// and valid when the result was written (KEM, 2026-12-21). Needs a Postgres with the migrations applied
// (CI_DATABASE_URL, QA-Testing.md §2); every test runs in a transaction that is rolled back.
import { sql } from "drizzle-orm";
import { createDb, uuidv7, type Db } from "@bcai/db";
import { afterAll, describe, expect, it } from "vitest";
import { evaluateReleaseGates } from "../../../../../packages/domain/src/release/index.js";
import { drizzleReleaseStore, type CandidateRow } from "./store.js";

const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;
const HASH = "a".repeat(64);

type Exec = Pick<Db, "execute">;
interface Seed {
  admin: string;
  version: string;
  marks: { paynow: string; visa: string; otherChannel: string; addedLater: string };
}

/** `reliedOn`: the logo result's marks_relied_on, or null for a result written before the column. */
async function seed(db: Exec, reliedOn: (keyof Seed["marks"])[] | null): Promise<Seed> {
  const u = { mai: uuidv7(), dung: uuidv7(), an: uuidv7() };
  const campaign = uuidv7();
  const asset = uuidv7();
  const version = uuidv7();
  const pack = uuidv7();
  const tag = campaign.slice(-12);
  for (const [name, uid] of Object.entries(u))
    await db.execute(sql`insert into "user"(id, name, email, display_name) values (${uid}, ${name}, ${`${name}-${tag}@example.com`}, ${name})`);
  await db.execute(sql`insert into campaign(id, name, owner_id, ends_at, created_by) values (${campaign}, ${`Marks ${tag}`}, ${u.an}, now() + interval '30 days', ${u.an})`);
  await db.execute(sql`insert into campaign_member(campaign_id, user_id, role, granted_by) values
    (${campaign}, ${u.mai}, 'maker', ${u.an}), (${campaign}, ${u.dung}, 'checker', ${u.an}), (${campaign}, ${u.an}, 'admin', ${u.an})`);

  const marks = { paynow: uuidv7(), visa: uuidv7(), otherChannel: uuidv7(), addedLater: uuidv7() };
  const mark = (id: string, label: string, channel: string, validUntil: string, createdAgo: string) =>
    db.execute(sql`insert into allowed_mark(id, campaign_id, label, owner_name, r2_key, sha256, original_name, mime, channels, valid_from, valid_until, permission_ref, added_by, created_at)
      values (${id}, ${campaign}, ${label}, 'Partner', ${`marks/${id}`}, ${HASH}, 'mark.png', 'image/png', ${`{${channel}}`}::text[],
              now() - interval '30 days', now() + ${validUntil}::interval, 'PERM-1', ${u.an}, now() - ${createdAgo}::interval)`);
  await mark(marks.paynow, "PayNow Singapore", "print", "-1 day", "30 days"); // expired yesterday
  await mark(marks.visa, "Visa", "print", "30 days", "30 days"); // still valid
  await mark(marks.otherChannel, "Social Partner", "social", "-1 day", "30 days"); // another channel
  await mark(marks.addedLater, "Late Partner", "print", "-1 hour", "1 day"); // added after scoring

  await db.execute(sql`insert into asset(id, campaign_id, name, created_by) values (${asset}, ${campaign}, 'Standee', ${u.mai})`);
  await db.execute(sql`insert into asset_version(id, asset_id, version_no, status, r2_key, sha256, original_name, mime, size_bytes, page_count, prepared_by, channel)
    values (${version}, ${asset}, 1, 'in_review', ${`versions/${version}`}, ${HASH}, 'standee.pdf', 'application/pdf', 100, 1, ${u.mai}, 'print')`);
  await db.execute(sql`insert into rule_pack(id, code, version, channels, valid_from, status) values (${pack}, ${`NF-PACK-MARKS-${tag}`}, '1.0.0', '{print}', now(), 'published')`);
  for (const checkType of ["logo", "brand", "mas"] as const) {
    const runId = uuidv7();
    const relied = checkType !== "logo" ? "{}" : reliedOn === null ? null : `{${reliedOn.map((k) => marks[k]).join(",")}}`;
    await db.execute(sql`insert into check_run(id, display_id, version_id, check_type, round, status, pack_id, settled_at)
      values (${runId}, ${`RUN-${checkType[0]}-${tag}-${runId.slice(-6)}`}, ${version}, ${checkType}, 1, 'succeeded', ${pack}, now() - interval '2 days')`);
    await db.execute(sql`insert into check_result(id, run_id, version_id, check_type, model_score, final_score, band, gates_applied, reason, uncertainty, model_id, prompt_version, schema_version, raw_ref, marks_relied_on, created_at)
      values (${uuidv7()}, ${runId}, ${version}, ${checkType}, 95, 95, 'pass', '{}', 'Seeded passing check', 'low', 'gemini-3.5-flash-lite', '1.0.0', '1.0.0', ${`raw/${runId}`}, ${relied}::uuid[], now() - interval '2 days')`);
  }
  await db.execute(sql`insert into decision(id, display_id, version_id, kind, actor_role, actor_id, idempotency_key)
    values (${uuidv7()}, ${`APR-M${tag}`}, ${version}, 'approve', 'checker', ${u.dung}, ${`apr-m-${tag}`})`);
  await db.execute(sql`update asset_version set status = 'approved' where id = ${version}`);
  return { admin: u.an, version, marks };
}

class Rollback extends Error {}

async function inRolledBackTx(db: Db, reliedOn: Parameters<typeof seed>[1], body: (row: CandidateRow) => void) {
  try {
    await db.transaction(async (tx) => {
      const s = await seed(tx, reliedOn);
      const rows = await drizzleReleaseStore(tx as unknown as Db).candidates(s.admin);
      body(rows.find((r) => r.versionId === s.version)!);
      throw new Rollback();
    });
    throw new Error("expected Rollback");
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
}

/** Gate 6 of the candidate, with every other fact passing. */
function gate6(row: CandidateRow) {
  const gates = evaluateReleaseGates(
    {
      version: { status: row.status, versionNo: row.versionNo, sha256: row.sha256, preparedBy: row.preparedBy },
      latestVersionNo: row.latestVersionNo,
      storedSha256: row.sha256,
      campaign: { status: row.campaignStatus, endsAt: row.campaignEndsAt },
      packs: row.packs,
      marks: row.marks,
      approverId: row.approval?.actorId ?? null,
      releaser: { userId: "someone-else", isCampaignAdmin: true },
    },
    new Date(),
  );
  return gates.find((g) => g.gate === 6)!;
}

describe.skipIf(!url)("FR-REL-02 release gate 6 and the marks Check 01 relied on", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  it("FR-REL-02 blocks a version whose Check 01 relied on a mark that has expired since", async () => {
    await inRolledBackTx(db, ["paynow"], (row) => {
      expect(row.marks.map((m) => m.label)).toEqual(["PayNow Singapore"]);
      expect(gate6(row)).toMatchObject({ passed: false, failureMessage: expect.stringContaining("PayNow Singapore") });
    });
  }, 30_000);

  it("FR-REL-02 passes when the expired mark is one Check 01 did not rely on", async () => {
    await inRolledBackTx(db, ["visa"], (row) => {
      expect(row.marks.map((m) => m.label)).toEqual(["Visa"]);
      expect(gate6(row).passed).toBe(true);
    });
  }, 30_000);

  it("FR-REL-02 a result written before marks were recorded counts every mark given to Check 01", async () => {
    await inRolledBackTx(db, null, (row) => {
      // Same campaign and channel, added and valid when the result was written: not the social-only mark,
      // not the one added after scoring.
      expect(row.marks.map((m) => m.label).sort()).toEqual(["PayNow Singapore", "Visa"]);
      expect(gate6(row).passed).toBe(false);
    });
  }, 30_000);
});
