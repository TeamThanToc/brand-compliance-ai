import { expect, it, vi } from "vitest";
import { createCampaignService } from "./campaigns.js";
import type { SqlExecutor, TransactionalStore } from "../roles/authorization.js";

// Service-level tests: a small fake answers each statement by its SQL, so the order of queries can change freely.
// The full integration run (real Postgres) is still to come with the PGlite suite.
const adminId = "019abcde-0000-7000-8000-000000000001";
const ownerId = "019abcde-0000-7000-8000-000000000002";
const campaignId = "019abcde-0000-7000-8000-000000000003";

interface Stored {
  id: string; name: string; ownerId: string; reviewDeadline: string | null; endsAt: string; status: string;
}

function fakeDatabase(actor: { orgRole: string; roles: string[] }, initial?: Stored) {
  let campaign = initial;
  const members: unknown[][] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('u.org_role AS "orgRole"')) {
      return { rows: [{ ...actor, campaignExists: Boolean(campaign) }] };
    }
    if (sql.includes('SELECT 1 FROM "user" WHERE id')) return { rows: [{ "?column?": 1 }] };
    if (sql.includes("pg_advisory_xact_lock") || sql.includes("status = 'active' AND lower(name)")) return { rows: [] };
    if (sql.includes("INSERT INTO campaign (")) {
      const [id, name, owner, reviewDeadline, endsAt] = params as [string, string, string, string | null, string];
      campaign = { id, name, ownerId: owner, reviewDeadline: reviewDeadline ?? null, endsAt, status: "active" };
      return { rows: [] };
    }
    if (sql.includes("INSERT INTO campaign_member")) { members.push([sql, ...params]); return { rows: [] }; }
    if (sql.includes("UPDATE campaign SET")) {
      const [, name, owner, reviewDeadline, endsAt, status] = params as [string, string, string, string | null, string, string];
      campaign = { ...campaign!, name, ownerId: owner, reviewDeadline: reviewDeadline ?? null, endsAt, status };
      return { rows: [] };
    }
    if (sql.includes('FROM campaign c JOIN "user" u')) {
      return {
        rows: campaign ? [{
          ...campaign, ownerName: "Owner Example", market: "SG", createdBy: adminId, createdAt: "2026-12-01T00:00:00Z",
        }] : [],
      };
    }
    throw new Error(`Unexpected statement: ${sql}`);
  });
  const executor = { query } as unknown as SqlExecutor;
  const db: TransactionalStore = { ...executor, transaction: (run) => run(executor) };
  return { db, members };
}

function dependencies() {
  return {
    recordEvent: vi.fn(), recordDenied: vi.fn(), newId: () => campaignId,
    createAsset: vi.fn(), overallBands: vi.fn(),
  };
}

it("AC-CAMP-01.1 creates an active campaign and gives the owner the Admin role", async () => {
  const { db, members } = fakeDatabase({ orgRole: "org_admin", roles: [] });
  const deps = dependencies();
  const campaign = await createCampaignService(db, deps).create(
    { userId: adminId, requestId: "request-test" },
    { name: "Q1 Cashback", ownerId, endsAt: "2027-03-31T00:00:00.000Z" },
  );
  expect(campaign).toMatchObject({ id: campaignId, name: "Q1 Cashback", ownerId, status: "active" });
  expect(members).toHaveLength(1);
  expect(members[0]?.[0]).toContain("'admin'");
  expect(members[0]?.slice(1)).toEqual([campaignId, ownerId, adminId]);
  expect(deps.recordEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "CAMPAIGN_CREATED" }));
});

it("AC-CAMP-02.2 records the old and new end dates when the end date changes", async () => {
  const before = "2027-03-31T00:00:00.000Z";
  const after = "2027-04-30T00:00:00.000Z";
  const { db } = fakeDatabase({ orgRole: "member", roles: ["admin"] }, {
    id: campaignId, name: "Q1 Cashback", ownerId, reviewDeadline: null, endsAt: before, status: "active",
  });
  const deps = dependencies();
  await createCampaignService(db, deps).update({ userId: ownerId, requestId: "request-test" }, campaignId, { endsAt: after });
  expect(deps.recordEvent).toHaveBeenCalledTimes(1);
  expect(deps.recordEvent.mock.calls[0]?.[1]).toMatchObject({
    action: "CAMPAIGN_UPDATED", campaignId, detail: { endsAt: { from: before, to: after } },
  });
});

const NOW = new Date("2026-12-21T04:00:00.000Z");
const PAST = "2026-12-20T15:59:59.000Z";
const LATER = "2027-03-31T15:59:59.000Z";

it("FR-CAMP-01 refuses an end date that has already passed", async () => {
  const { db } = fakeDatabase({ orgRole: "org_admin", roles: [] });
  const deps = { ...dependencies(), now: () => NOW };
  await expect(createCampaignService(db, deps).create(
    { userId: adminId, requestId: "request-test" },
    { name: "Q1 Cashback", ownerId, endsAt: PAST },
  )).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  expect(deps.recordEvent).not.toHaveBeenCalled();
});

it("FR-CAMP-02 refuses moving the end date into the past, but saves other changes to an ended campaign", async () => {
  const stored = { id: campaignId, name: "Q1 Cashback", ownerId, reviewDeadline: null, endsAt: LATER, status: "active" };
  const deps = { ...dependencies(), now: () => NOW };
  const open = fakeDatabase({ orgRole: "member", roles: ["admin"] }, stored);
  await expect(createCampaignService(open.db, deps).update({ userId: ownerId, requestId: "request-test" }, campaignId, { endsAt: PAST }))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });

  const ended = fakeDatabase({ orgRole: "member", roles: ["admin"] }, { ...stored, endsAt: PAST });
  await expect(createCampaignService(ended.db, deps).update({ userId: ownerId, requestId: "request-test" }, campaignId, { name: "Q1 Cashback (ended)", endsAt: PAST }))
    .resolves.toMatchObject({ name: "Q1 Cashback (ended)", endsAt: PAST });
});

it("FR-CAMP-06 a repeated create request with the same key returns the first asset and records it once", async () => {
  const stored = { id: campaignId, name: "Q1 Cashback", ownerId, reviewDeadline: null, endsAt: LATER, status: "active" };
  const { db } = fakeDatabase({ orgRole: "member", roles: ["maker"] }, stored);
  const assets = new Map<string, Record<string, unknown>>();
  const base = db.query.bind(db);
  db.query = (async (sql: string, params: unknown[] = []) => {
    if (sql.includes("FROM asset WHERE id")) return { rows: assets.has(params[0] as string) ? [assets.get(params[0] as string)!] : [] };
    return base(sql, params);
  }) as SqlExecutor["query"];
  db.transaction = (run) => run(db);
  const deps = {
    ...dependencies(), now: () => NOW,
    createAsset: vi.fn(async (_tx: SqlExecutor, input: { id?: string; campaignId: string; name: string; actorId: string }) => {
      const asset = { id: input.id!, displayId: `AS-${assets.size + 101}`, campaignId: input.campaignId, name: input.name, createdBy: input.actorId, versionCounter: 0, createdAt: NOW.toISOString() };
      assets.set(asset.id, asset);
      return asset;
    }),
  };
  const service = createCampaignService(db, deps);
  const request = () => service.createAsset({ userId: ownerId, requestId: "request-test" }, campaignId, { name: "Standee", requestKey: "key-12345678" });
  const first = await request();
  await expect(request()).resolves.toEqual(first);
  expect(deps.createAsset).toHaveBeenCalledTimes(1);
  expect(deps.recordEvent).toHaveBeenCalledTimes(1);
  // The same key with another name is a different request, not a silent replay.
  await expect(service.createAsset({ userId: ownerId, requestId: "request-test" }, campaignId, { name: "Flyer", requestKey: "key-12345678" }))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
});

it("FR-CAMP-06 refuses a new asset once the campaign's end date has passed", async () => {
  const { db } = fakeDatabase({ orgRole: "member", roles: ["maker"] }, {
    id: campaignId, name: "Q1 Cashback", ownerId, reviewDeadline: null, endsAt: PAST, status: "active",
  });
  const deps = { ...dependencies(), now: () => NOW };
  await expect(createCampaignService(db, deps).createAsset({ userId: ownerId, requestId: "request-test" }, campaignId, { name: "Standee Orchard Road" }))
    .rejects.toMatchObject({ code: "CAMPAIGN_INACTIVE" });
  expect(deps.createAsset).not.toHaveBeenCalled();
});
