import type {
  AllowedMark, AllowedMarkInputSchema, CampaignPackMapping, Channel, RulePackStatus,
} from "@bcai/contracts";
import { UPLOAD_LIMITS } from "@bcai/contracts";
import { canMapPack } from "../../../../../packages/domain/src/campaigns/references.js";
import {
  createAuthorizer, isDatabaseId, ModuleError, requireDatabaseId,
  type RecordDenial, type RequestActor, type SqlExecutor, type TransactionalStore,
} from "../roles/authorization.js";
import type { RecordCampaignEvent } from "../roles/events.js";

type MarkInput = ReturnType<typeof AllowedMarkInputSchema.parse>;
type MarkRow = Omit<AllowedMark, "validFrom" | "validUntil" | "createdAt"> & {
  validFrom: Date | string;
  validUntil: Date | string;
  createdAt: Date | string;
};

export interface MarkFile {
  name: string;
  bytes: Uint8Array;
}

export interface MarkStorage {
  /** Rejects with HASH_MISMATCH if R2 does not accept the supplied SHA-256. */
  put(key: string, bytes: Uint8Array, mime: AllowedMark["mime"], sha256: string): Promise<void>;
  delete(key: string): Promise<void>;
}

const markColumns = `id, campaign_id AS "campaignId", label, owner_name AS "ownerName",
  original_name AS "fileName", mime, sha256, channels, valid_from AS "validFrom", valid_until AS "validUntil",
  permission_ref AS "permissionRef", added_by AS "addedBy", created_at AS "createdAt"`;

function formatMark(row: MarkRow): AllowedMark {
  return {
    ...row,
    validFrom: new Date(row.validFrom).toISOString(),
    validUntil: new Date(row.validUntil).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

async function lockCampaign(db: SqlExecutor, campaignId: string) {
  requireDatabaseId(campaignId);
  const { rows } = await db.query<{ market: string; status: string }>(
    "SELECT market, status FROM campaign WHERE id = $1 FOR UPDATE", [campaignId],
  );
  const campaign = rows[0];
  if (!campaign) throw new ModuleError("NOT_FOUND", "Campaign not found.");
  return campaign;
}

function requireWritable(status: string): void {
  if (status === "archived") throw new ModuleError("CAMPAIGN_INACTIVE", "This campaign is archived.");
}

function imageMime(bytes: Uint8Array): AllowedMark["mime"] {
  if (bytes.byteLength > UPLOAD_LIMITS.markBytes) throw new ModuleError("FILE_TOO_LARGE", "Use an image of up to 5 MB.");
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  throw new ModuleError("VALIDATION_FAILED", "Use a PNG or JPG reference image.");
}

const mappingColumns = `cp.campaign_id AS "campaignId", cp.channel, p.id AS "packId",
  p.code AS "packCode", p.version AS "packVersion"`;

export function createCampaignReferenceService(
  db: TransactionalStore, deps: { storage: MarkStorage; newId: () => string; recordEvent: RecordCampaignEvent; recordDenied: RecordDenial },
) {
  const { storage, newId, recordEvent, recordDenied } = deps;
  return {
    async listPacks(session: RequestActor, campaignId: string) {
      await createAuthorizer(db, recordDenied).action(session, campaignId, "campaign.read");
      const { rows } = await db.query<CampaignPackMapping>(`
        SELECT ${mappingColumns} FROM campaign_pack cp JOIN rule_pack p ON p.id = cp.pack_id
        WHERE cp.campaign_id = $1 ORDER BY cp.channel`, [campaignId]);
      return rows;
    },

    setPack(session: RequestActor, campaignId: string, channel: Channel, packId: string) {
      return db.transaction(async (tx) => {
        const campaign = await lockCampaign(tx, campaignId);
        const actor = await createAuthorizer(tx, recordDenied).action(session, campaignId, "campaign.manage");
        requireWritable(campaign.status);
        if (!isDatabaseId(packId)) throw new ModuleError("VALIDATION_FAILED", "Choose a valid rule pack.");
        const { rows } = await tx.query<{
          code: string; version: string; market: string; status: RulePackStatus; channels: Channel[];
        }>("SELECT code, version, market, status, channels FROM rule_pack WHERE id = $1 FOR SHARE", [packId]);
        const pack = rows[0];
        if (!pack || !canMapPack(pack, campaign.market, channel)) {
          throw new ModuleError("VALIDATION_FAILED", "Choose a published pack for this market and channel.");
        }
        const previous = await tx.query<CampaignPackMapping>(`
          SELECT ${mappingColumns} FROM campaign_pack cp JOIN rule_pack p ON p.id = cp.pack_id
          WHERE cp.campaign_id = $1 AND cp.channel = $2`, [campaignId, channel]);
        if (previous.rows[0]?.packId !== packId) {
          await tx.query(`
            INSERT INTO campaign_pack (campaign_id, channel, pack_id) VALUES ($1, $2, $3)
            ON CONFLICT (campaign_id, channel) DO UPDATE SET pack_id = EXCLUDED.pack_id`, [campaignId, channel, packId]);
          await recordEvent(tx, {
            actor, campaignId, action: "PACK_MAPPED", packRef: `${pack.code}@${pack.version}`,
            detail: { channel, fromPackId: previous.rows[0]?.packId ?? null, toPackId: packId },
          });
        }
        return { campaignId, channel, packId, packCode: pack.code, packVersion: pack.version };
      });
    },

    async listMarks(session: RequestActor, campaignId: string) {
      await createAuthorizer(db, recordDenied).action(session, campaignId, "campaign.read");
      const { rows } = await db.query<MarkRow>(`
        SELECT ${markColumns} FROM allowed_mark WHERE campaign_id = $1 ORDER BY created_at DESC, id`, [campaignId]);
      return rows.map(formatMark);
    },

    async createMark(session: RequestActor, campaignId: string, input: MarkInput, file: MarkFile) {
      const id = newId();
      const key = `marks/${campaignId}/${id}`;
      let stored = false;
      try {
        return await db.transaction(async (tx) => {
          const campaign = await lockCampaign(tx, campaignId);
          const actor = await createAuthorizer(tx, recordDenied).action(session, campaignId, "campaign.manage");
          requireWritable(campaign.status);
          const permissionRef = input.permissionRef.trim();
          const label = input.label.trim();
          const ownerName = input.ownerName.trim();
          if (!permissionRef || !label || !ownerName || !file.name.trim() || !input.channels.length) {
            throw new ModuleError("VALIDATION_FAILED", "Enter a label, owner, channel, image and permission reference.");
          }
          if (!(Date.parse(input.validFrom) < Date.parse(input.validUntil))) {
            throw new ModuleError("VALIDATION_FAILED", "The end date must be after the start date.");
          }
          const mime = imageMime(file.bytes);
          await storage.put(key, file.bytes, mime, input.sha256);
          stored = true;
          const { rows } = await tx.query<MarkRow>(`
            INSERT INTO allowed_mark (
              id, campaign_id, label, owner_name, r2_key, sha256, original_name, mime,
              channels, valid_from, valid_until, permission_ref, added_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            RETURNING ${markColumns}`,
            [id, campaignId, label, ownerName, key, input.sha256, file.name, mime,
              [...new Set(input.channels)], input.validFrom, input.validUntil, permissionRef, actor.userId],
          );
          const mark = formatMark(rows[0]!);
          await recordEvent(tx, { actor, campaignId, action: "MARK_ADDED", detail: { markId: id, label, validUntil: mark.validUntil } });
          return mark;
        });
      } catch (error) {
        if (stored) {
          // A lost commit response may still mean the row exists. Keep the object unless the row is absent.
          const row = await db.query("SELECT 1 FROM allowed_mark WHERE id = $1", [id]).catch(() => null);
          if (row && !row.rows.length) await storage.delete(key).catch(() => undefined);
        }
        throw error;
      }
    },

    endMark(session: RequestActor, campaignId: string, markId: string, validUntil: string) {
      return db.transaction(async (tx) => {
        const campaign = await lockCampaign(tx, campaignId);
        const actor = await createAuthorizer(tx, recordDenied).action(session, campaignId, "campaign.manage");
        requireWritable(campaign.status);
        requireDatabaseId(markId);
        const previous = await tx.query<MarkRow>(`
          SELECT ${markColumns} FROM allowed_mark WHERE campaign_id = $1 AND id = $2 FOR UPDATE`, [campaignId, markId]);
        const row = previous.rows[0];
        if (!row) throw new ModuleError("NOT_FOUND", "Allowed mark not found.");
        const mark = formatMark(row);
        if (!(Date.parse(mark.validFrom) < Date.parse(validUntil) && Date.parse(validUntil) < Date.parse(mark.validUntil))) {
          throw new ModuleError("VALIDATION_FAILED", "Choose an earlier end date after the start date.");
        }
        const updated = await tx.query<MarkRow>(`
          UPDATE allowed_mark SET valid_until = $3 WHERE campaign_id = $1 AND id = $2 RETURNING ${markColumns}
        `, [campaignId, markId, validUntil]);
        const next = formatMark(updated.rows[0]!);
        await recordEvent(tx, {
          actor, campaignId, action: "MARK_ENDED", detail: { markId, from: mark.validUntil, to: next.validUntil },
        });
        return next;
      });
    },
  };
}
