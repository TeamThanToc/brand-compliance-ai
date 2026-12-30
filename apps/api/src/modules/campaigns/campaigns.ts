import type {
  Asset, Band, Campaign, CampaignOverviewItem, CreateCampaignInputSchema, UpdateCampaignInputSchema,
} from "@bcai/contracts";
import { canChangeCampaignStatus, summarizeCampaign, type CampaignFilters } from "../../../../../packages/domain/src/campaigns/index.js";
import {
  createAuthorizer, getActor, isDatabaseId, ModuleError, requireDatabaseId, type RecordDenial, type RequestActor,
  type SqlExecutor, type TransactionalStore,
} from "../roles/authorization.js";
import type { RecordCampaignEvent } from "../roles/events.js";

type CreateCampaign = ReturnType<typeof CreateCampaignInputSchema.parse>;
type UpdateCampaign = ReturnType<typeof UpdateCampaignInputSchema.parse>;
type CampaignRow = Omit<Campaign, "reviewDeadline" | "endsAt" | "createdAt"> & {
  reviewDeadline: Date | string | null;
  endsAt: Date | string;
  createdAt: Date | string;
};

const campaignColumns = `
  SELECT c.id, c.name, c.owner_id AS "ownerId", u.display_name AS "ownerName", c.market,
         c.review_deadline AS "reviewDeadline", c.ends_at AS "endsAt", c.status,
         c.created_by AS "createdBy", c.created_at AS "createdAt"
  FROM campaign c JOIN "user" u ON u.id = c.owner_id`;

function toCampaign(row: CampaignRow): Campaign {
  return {
    ...row,
    reviewDeadline: row.reviewDeadline ? new Date(row.reviewDeadline).toISOString() : null,
    endsAt: new Date(row.endsAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

async function getCampaign(db: SqlExecutor, campaignId: string, lock = false): Promise<Campaign> {
  requireDatabaseId(campaignId);
  const { rows } = await db.query<CampaignRow>(`
    ${campaignColumns} WHERE c.id = $1 ${lock ? "FOR UPDATE OF c" : ""}`, [campaignId]);
  const campaign = rows[0];
  if (!campaign) throw new ModuleError("NOT_FOUND", "Campaign not found.");
  return toCampaign(campaign);
}

async function ensureActiveName(db: SqlExecutor, name: string, exceptId: string | null) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended(lower($1), 0))", [name]);
  const { rows } = await db.query(
    `SELECT 1 FROM campaign WHERE status = 'active' AND lower(name) = lower($1)
       AND ($2::uuid IS NULL OR id <> $2) LIMIT 1`,
    [name, exceptId],
  );
  if (rows.length) throw new ModuleError("VALIDATION_FAILED", "An active campaign already uses this name.");
}

function checkSettings(name: string, endsAt: string, reviewDeadline: string | null) {
  if (!name || name.length > 120) throw new ModuleError("VALIDATION_FAILED", "Enter a campaign name of up to 120 characters.");
  if (!Number.isFinite(Date.parse(endsAt)) || (reviewDeadline && !(Date.parse(reviewDeadline) <= Date.parse(endsAt)))) {
    throw new ModuleError("VALIDATION_FAILED", "The review deadline must be on or before the end date.");
  }
}

interface CampaignDependencies {
  recordEvent: RecordCampaignEvent;
  recordDenied: RecordDenial;
  newId: () => string;
  /** M1 creates the asset inside the caller's transaction. */
  createAsset: (tx: SqlExecutor, input: { id?: string; campaignId: string; name: string; actorId: string }) => Promise<Asset>;
  /** M2 supplies the current effective bands, including overrides. */
  overallBands: (db: SqlExecutor, versionIds: string[]) => Promise<ReadonlyMap<string, Band>>;
  /** The request's clock; tests pass a fixed one. */
  now?: () => Date;
}

/** An end date that has passed blocks uploads, submissions and releases (FR-CAMP-01), so it cannot be newly set. */
function checkFutureEnd(endsAt: string, now: Date) {
  if (Date.parse(endsAt) <= now.getTime()) throw new ModuleError("VALIDATION_FAILED", "The end date cannot be in the past.");
}

/** The same user repeating one request key gets the same asset id, so a retry cannot create a second asset. */
async function assetIdFor(userId: string, campaignId: string, requestKey: string): Promise<string> {
  const input = new TextEncoder().encode(JSON.stringify(["assets/create/v1", userId, campaignId, requestKey]));
  const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-256", input))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function createCampaignService(db: TransactionalStore, deps: CampaignDependencies) {
  const now = () => deps.now?.() ?? new Date();
  return {
    async list(session: RequestActor) {
      const actor = await getActor(db, session, null);
      const { rows } = await db.query<CampaignRow>(`
        ${campaignColumns}
        WHERE c.status <> 'archived' AND (
          $2 = 'org_admin' OR EXISTS(SELECT 1 FROM campaign_member cm WHERE cm.campaign_id = c.id AND cm.user_id = $1)
        ) ORDER BY c.created_at DESC, c.id`, [actor.userId, actor.orgRole]);
      return rows.map(toCampaign);
    },

    create(session: RequestActor, input: CreateCampaign) {
      return db.transaction(async (tx) => {
        const actor = await createAuthorizer(tx, deps.recordDenied).action(session, null, "campaign.create");
        const name = input.name.trim();
        const reviewDeadline = input.reviewDeadline ?? null;
        checkSettings(name, input.endsAt, reviewDeadline);
        checkFutureEnd(input.endsAt, now());
        if (!isDatabaseId(input.ownerId)) throw new ModuleError("VALIDATION_FAILED", "Choose a valid campaign owner.");
        const owner = await tx.query("SELECT 1 FROM \"user\" WHERE id = $1", [input.ownerId]);
        if (!owner.rows.length) throw new ModuleError("VALIDATION_FAILED", "Choose a valid campaign owner.");
        await ensureActiveName(tx, name, null);
        const id = deps.newId();
        await tx.query(`
          INSERT INTO campaign (id, name, owner_id, review_deadline, ends_at, created_by)
          VALUES ($1, $2, $3, $4, $5, $6)`, [id, name, input.ownerId, reviewDeadline, input.endsAt, actor.userId]);
        await tx.query(`
          INSERT INTO campaign_member (campaign_id, user_id, role, granted_by)
          VALUES ($1, $2, 'admin', $3)`, [id, input.ownerId, actor.userId]);
        const campaign = await getCampaign(tx, id);
        await deps.recordEvent(tx, {
          actor, campaignId: id, action: "CAMPAIGN_CREATED",
          detail: { name, ownerId: input.ownerId, reviewDeadline: campaign.reviewDeadline, endsAt: campaign.endsAt },
        });
        return campaign;
      });
    },

    update(session: RequestActor, campaignId: string, input: UpdateCampaign) {
      return db.transaction(async (tx) => {
        const before = await getCampaign(tx, campaignId, true);
        const actor = await createAuthorizer(tx, deps.recordDenied).action(session, campaignId, "campaign.manage");
        if (before.status === "archived") throw new ModuleError("INVALID_TRANSITION", "Archived campaigns are read-only.");
        if (input.status && input.status !== before.status && !canChangeCampaignStatus(before.status, input.status)) {
          throw new ModuleError("INVALID_TRANSITION", "Lock the campaign before archiving it.");
        }

        const name = input.name?.trim() ?? before.name;
        const ownerId = input.ownerId ?? before.ownerId;
        const reviewDeadline = input.reviewDeadline === undefined ? before.reviewDeadline : input.reviewDeadline;
        const endsAt = input.endsAt ?? before.endsAt;
        const status = input.status ?? before.status;
        checkSettings(name, endsAt, reviewDeadline);
        // Only a changed end date is checked: an ended campaign can still be renamed, locked or archived.
        if (Date.parse(endsAt) !== Date.parse(before.endsAt)) checkFutureEnd(endsAt, now());
        if (ownerId !== before.ownerId) {
          if (!isDatabaseId(ownerId)) throw new ModuleError("VALIDATION_FAILED", "Choose a valid campaign owner.");
          const admin = await tx.query(`
            SELECT 1 FROM campaign_member WHERE campaign_id = $1 AND user_id = $2 AND role = 'admin'
          `, [campaignId, ownerId]);
          if (!admin.rows.length) throw new ModuleError("VALIDATION_FAILED", "The new owner must be a campaign Admin.");
        }
        if (status === "active") await ensureActiveName(tx, name, campaignId);

        await tx.query(`
          UPDATE campaign SET name = $2, owner_id = $3, review_deadline = $4, ends_at = $5, status = $6
          WHERE id = $1`, [campaignId, name, ownerId, reviewDeadline, endsAt, status]);
        const after = await getCampaign(tx, campaignId);
        const fields = ["name", "ownerId", "reviewDeadline", "endsAt", "status"] as const;
        const changed = fields.filter((field) => before[field] !== after[field]);
        if (changed.length) {
          await deps.recordEvent(tx, {
            actor, campaignId,
            action: changed.includes("status") ? "CAMPAIGN_STATUS_CHANGED" : "CAMPAIGN_UPDATED",
            detail: Object.fromEntries(changed.map((field) => [field, { from: before[field], to: after[field] }])),
          });
        }
        return after;
      });
    },

    overview(session: RequestActor, campaignId: string, filters?: CampaignFilters) {
      return db.transaction(async (tx) => {
        await createAuthorizer(tx, deps.recordDenied).action(session, campaignId, "campaign.read");
        const campaign = await getCampaign(tx, campaignId);
        const { rows } = await tx.query<Omit<CampaignOverviewItem, "overallBand" | "lastChangedAt"> & {
          lastChangedAt: Date | string;
        }>(`
          SELECT a.id AS "assetId", a.display_id AS "displayId", a.name,
                 v.id AS "latestVersionId", v.version_no AS "latestVersionNo", v.status AS "latestStatus",
                 v.channel, v.prepared_by AS "preparerId", u.display_name AS "preparerName",
                 coalesce(v.status_changed_at, a.created_at) AS "lastChangedAt"
          FROM asset a
          LEFT JOIN LATERAL (
            SELECT * FROM asset_version WHERE asset_id = a.id
            ORDER BY (status = 'discarded'), version_no DESC LIMIT 1
          ) v ON true
          LEFT JOIN "user" u ON u.id = v.prepared_by
          WHERE a.campaign_id = $1 ORDER BY "lastChangedAt" DESC, a.id`, [campaignId]);
        const ids = rows.flatMap((row) => row.latestVersionId ? [row.latestVersionId] : []);
        const bands = ids.length ? await deps.overallBands(tx, ids) : null;
        const items = rows.map((row) => ({
          ...row,
          overallBand: row.latestVersionId ? bands?.get(row.latestVersionId) ?? null : null,
          lastChangedAt: new Date(row.lastChangedAt).toISOString(),
        }));
        return { campaign, ...summarizeCampaign(items, filters) };
      });
    },

    createAsset(session: RequestActor, campaignId: string, input: { name: string; requestKey?: string }) {
      return db.transaction(async (tx) => {
        const campaign = await getCampaign(tx, campaignId, true);
        const actor = await createAuthorizer(tx, deps.recordDenied).action(session, campaignId, "asset.create");
        const id = input.requestKey ? await assetIdFor(actor.userId, campaignId, input.requestKey) : undefined;
        if (id) {
          // The campaign row is locked above, so a concurrent repeat waits here and then finds the asset.
          const earlier = await tx.query<Asset & { createdAt: Date | string }>(`
            SELECT id, display_id AS "displayId", campaign_id AS "campaignId", name, created_by AS "createdBy",
                   version_counter AS "versionCounter", created_at AS "createdAt"
            FROM asset WHERE id = $1`, [id]);
          const found = earlier.rows[0];
          if (found) {
            if (found.name !== input.name.trim()) throw new ModuleError("VALIDATION_FAILED", "That request was already used for another asset.");
            return { ...found, createdAt: new Date(found.createdAt).toISOString() };
          }
        }
        // Same rule as upload and submit (assets/data.ts): a campaign past its end date takes no new work.
        if (campaign.status !== "active" || Date.parse(campaign.endsAt) <= now().getTime()) {
          throw new ModuleError("CAMPAIGN_INACTIVE", "The campaign is not active.");
        }
        const name = input.name.trim();
        if (!name || name.length > 120) throw new ModuleError("VALIDATION_FAILED", "Enter an asset name of up to 120 characters.");
        const asset = await deps.createAsset(tx, { id, campaignId, name, actorId: actor.userId });
        await deps.recordEvent(tx, { actor, campaignId, action: "ASSET_CREATED", assetId: asset.id, detail: { name } });
        return asset;
      });
    },
  };
}
