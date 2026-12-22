// Owner: M5 (Ownership.md). Database tests of invitations and reset links (FR-AUTH-02, FR-AUTH-04, FR-HIST-01).
// They need a Postgres with the migrations applied: the gatekeeper's `ci` branch through CI_DATABASE_URL
// (QA-Testing.md §2, "Database" layer). Without it they do not run. Every test runs in a transaction that is
// rolled back; every row uses fresh ids and @example.com emails (ADR-022).
import { createDb, schema, uuidv7, type Db } from "@bcai/db";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { applyPasswordReset, createInvitation, issueResetLink, validateResetLink } from "./accounts.js";

const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;
const ORIGIN = "https://app.example.com";
const NOW = new Date();
const hashPassword = async (password: string) => "test-hash:" + password;

class Rollback extends Error {}

async function seed(db: Db) {
  const admin = uuidv7();
  const user = uuidv7();
  const campaign = uuidv7();
  const tag = campaign.slice(-12);
  await db.execute(sql`insert into "user"(id, name, email, display_name, org_role) values
    (${admin}, 'Olivia', ${`olivia-${tag}@example.com`}, 'Olivia', 'org_admin'),
    (${user}, 'Mai', ${`mai-${tag}@example.com`}, 'Mai', 'member')`);
  await db.execute(sql`insert into campaign(id, name, owner_id, ends_at, created_by) values (${campaign}, ${`Q1 ${tag}`}, ${admin}, now() + interval '30 days', ${admin})`);
  await db.execute(sql`insert into campaign_member(campaign_id, user_id, role, granted_by) values (${campaign}, ${admin}, 'admin', ${admin})`);
  return { admin: { userId: admin, orgRole: "org_admin" as const }, user, campaign, tag };
}

const tokenOf = (link: string) => link.slice(link.lastIndexOf("/") + 1);

describe.skipIf(!url)("FR-AUTH-04 and FR-AUTH-02 on Postgres", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  /** Runs `body` in a transaction and rolls it back, so nothing stays in the database. */
  async function inRollback(body: (tx: Db) => Promise<void>) {
    await db.transaction(async (tx) => {
      await body(tx as unknown as Db);
      throw new Rollback();
    }).catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  }

  it("AC-AUTH-04.1 ends an older unused reset link when a newer one is issued", async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      const first = await issueResetLink(tx, s.admin, s.user, ORIGIN, NOW);
      const second = await issueResetLink(tx, s.admin, s.user, ORIGIN, NOW);
      await expect(validateResetLink(tx, tokenOf(first.resetUrl), NOW)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(validateResetLink(tx, tokenOf(second.resetUrl), NOW)).resolves.toMatchObject({ valid: true });
    });
  });

  it("AC-AUTH-04.1 leaves no other link usable once a password is set", async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      const first = await issueResetLink(tx, s.admin, s.user, ORIGIN, NOW);
      // A link issued before this fix could still be open: put one back to unused by hand.
      const second = await issueResetLink(tx, s.admin, s.user, ORIGIN, NOW);
      await tx.update(schema.passwordReset).set({ usedAt: null }).where(eq(schema.passwordReset.userId, s.user));
      await applyPasswordReset(tx, tokenOf(second.resetUrl), "Nera-Sample-Pass-2026", NOW, hashPassword);
      await expect(applyPasswordReset(tx, tokenOf(first.resetUrl), "Another-Sample-Pass-2026", NOW, hashPassword))
        .rejects.toMatchObject({ code: "NOT_FOUND" });
      const open = await tx.select().from(schema.passwordReset)
        .where(and(eq(schema.passwordReset.userId, s.user), sql`${schema.passwordReset.usedAt} is null`));
      expect(open).toHaveLength(0);
    });
  });

  it("FR-CAMP-02 refuses an invitation into an archived (read-only) campaign with CAMPAIGN_INACTIVE", async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      await tx.execute(sql`update campaign set status = 'archived' where id = ${s.campaign}`);
      await expect(createInvitation(tx, s.admin, s.campaign, { email: `new-${s.tag}@example.com`, roles: ["maker"] }, ORIGIN, NOW, "req-test-0002"))
        .rejects.toMatchObject({ code: "CAMPAIGN_INACTIVE" });
    });
  });

  it("AC-HIST-01.1 records INVITATION_CREATED when an invitation is made", async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      const { invitation } = await createInvitation(tx, s.admin, s.campaign, { email: `new-${s.tag}@example.com`, roles: ["maker"] }, ORIGIN, NOW, "req-test-0001");
      const rows = await tx.select().from(schema.auditEvent)
        .where(and(eq(schema.auditEvent.campaignId, s.campaign), eq(schema.auditEvent.action, "INVITATION_CREATED")));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actorId: s.admin.userId, outcome: "ok", requestId: "req-test-0001" });
      expect(rows[0]?.detail).toMatchObject({ invitationId: invitation.id, roles: ["maker"] });
      expect(JSON.stringify(rows[0]?.detail)).not.toContain("@example.com");
    });
  });
});
