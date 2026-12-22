// A repeated create-asset request against real Postgres (FR-CAMP-06). Needs a Postgres with the
// migrations applied (CI_DATABASE_URL); everything runs in one transaction that is rolled back.
import { createDb, uuidv7 } from "@bcai/db";
import { afterAll, describe, expect, it, vi } from "vitest";
import { campaignAssets } from "./campaign-assets.js";
import { createCampaignService } from "./modules/campaigns/campaigns.js";
import type { SqlExecutor } from "./modules/roles/database.js";

const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;

describe.skipIf(!url)("FR-CAMP-06 create asset on Postgres", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  it("FR-CAMP-06 the same request key creates one asset", async () => {
    const client = await db.$client.connect();
    try {
      await client.query("BEGIN");
      const tx: SqlExecutor = { query: (sql, args) => client.query(sql, args) };
      const maker = uuidv7();
      const campaignId = uuidv7();
      await tx.query(`INSERT INTO "user"(id, name, email, display_name) VALUES ($1, 'Mai', $2, 'Mai')`, [maker, `${maker}@example.com`]);
      await tx.query(`INSERT INTO campaign (id, name, owner_id, ends_at, created_by) VALUES ($1, $2, $3, now() + interval '30 days', $3)`,
        [campaignId, `Request key ${campaignId}`, maker]);
      await tx.query(`INSERT INTO campaign_member (campaign_id, user_id, role, granted_by) VALUES ($1, $2, 'maker', $2)`, [campaignId, maker]);

      const service = createCampaignService(
        { ...tx, transaction: (run) => run(tx) },
        { newId: uuidv7, recordEvent: vi.fn(), recordDenied: vi.fn(), ...campaignAssets },
      );
      const actor = { userId: maker, requestId: "request-key-test" };
      const create = (requestKey?: string) => service.createAsset(actor, campaignId, { name: "Standee", requestKey });
      const first = await create("key-12345678");
      await expect(create("key-12345678")).resolves.toEqual(first);
      expect((await create("key-87654321")).id).not.toBe(first.id);
      const { rows } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM asset WHERE campaign_id = $1", [campaignId]);
      expect(rows[0]?.n).toBe(2);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
});
