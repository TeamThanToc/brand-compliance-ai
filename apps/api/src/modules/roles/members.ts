import type { CampaignMember, Role } from "@bcai/contracts";
import {
  createAuthorizer, ModuleError, requireDatabaseId, type AuthorizedActor, type RecordDenial, type RequestActor,
  type SqlExecutor, type TransactionalStore,
} from "./authorization.js";

export interface CampaignEvent {
  action: string;
  actor: AuthorizedActor;
  campaignId: string;
  detail: Record<string, unknown>;
  assetId?: string;
  packRef?: string;
}

/** Adapt to M4's recordEvent() with the supplied transaction. */
export type RecordCampaignEvent = (tx: SqlExecutor, event: CampaignEvent) => Promise<void>;

type MemberRow = Omit<CampaignMember, "grantedAt"> & { grantedAt: Date | string };

const memberColumns = `
  SELECT u.id AS "userId", u.display_name AS "displayName", u.email,
         array_agg(cm.role ORDER BY cm.role) AS roles, min(cm.created_at) AS "grantedAt"
  FROM campaign_member cm JOIN "user" u ON u.id = cm.user_id`;

function toMember(row: MemberRow): CampaignMember {
  return { ...row, grantedAt: new Date(row.grantedAt).toISOString() };
}

export function createMemberService(
  db: TransactionalStore, recordEvent: RecordCampaignEvent, recordDenied: RecordDenial,
) {
  return {
    async list(session: RequestActor, campaignId: string) {
      await createAuthorizer(db, recordDenied).action(session, campaignId, "members.manage");
      const { rows } = await db.query<MemberRow>(`
        ${memberColumns} WHERE cm.campaign_id = $1
        GROUP BY u.id ORDER BY u.display_name, u.id`, [campaignId]);
      return rows.map(toMember);
    },

    update(session: RequestActor, campaignId: string, userId: string, roles: readonly Role[]) {
      requireDatabaseId(campaignId);
      return db.transaction(async (tx) => {
        // All removals in this campaign take the same lock before checking the Admin count.
        const { rows: campaigns } = await tx.query<{ status: string; ownerId: string }>(
          'SELECT status, owner_id AS "ownerId" FROM campaign WHERE id = $1 FOR UPDATE', [campaignId],
        );
        const actor = await createAuthorizer(tx, recordDenied).action(session, campaignId, "members.manage");
        requireDatabaseId(userId);
        if (campaigns[0]?.status === "archived") {
          throw new ModuleError("CAMPAIGN_INACTIVE", "This campaign is archived.");
        }
        const { rows } = await tx.query<MemberRow>(`
          ${memberColumns} WHERE cm.campaign_id = $1 AND cm.user_id = $2
          GROUP BY u.id`, [campaignId, userId]);
        const member = rows[0];
        if (!member) throw new ModuleError("NOT_FOUND", "Member not found.");

        const next = [...new Set(roles)].sort();
        if (member.roles.includes("admin") && !next.includes("admin")) {
          const { rows: admins } = await tx.query<{ userId: string }>(`
            SELECT user_id AS "userId" FROM campaign_member
            WHERE campaign_id = $1 AND role = 'admin' AND user_id <> $2 LIMIT 1`, [campaignId, userId]);
          if (!admins.length) {
            throw new ModuleError("VALIDATION_FAILED", "A campaign must keep at least one Admin.");
          }
          if (campaigns[0]?.ownerId === userId) {
            throw new ModuleError("VALIDATION_FAILED", "Transfer campaign ownership before removing the owner's Admin role.");
          }
        }

        const added = next.filter((role) => !member.roles.includes(role));
        const removed = member.roles.filter((role) => !next.includes(role));
        if (added.length || removed.length) {
          await tx.query(`
            INSERT INTO campaign_member (campaign_id, user_id, role, granted_by)
            SELECT $1, $2, role, $3 FROM unnest($4::text[]) AS role`, [campaignId, userId, actor.userId, added]);
          await tx.query(`
            DELETE FROM campaign_member WHERE campaign_id = $1 AND user_id = $2 AND role = ANY($3::text[])
          `, [campaignId, userId, removed]);
          await recordEvent(tx, {
            action: "MEMBER_ROLES_CHANGED", actor, campaignId,
            detail: { memberId: userId, from: member.roles, to: next },
          });
        }
        if (!next.length) return null;
        const updated = await tx.query<MemberRow>(`
          ${memberColumns} WHERE cm.campaign_id = $1 AND cm.user_id = $2 GROUP BY u.id
        `, [campaignId, userId]);
        return toMember(updated.rows[0]!);
      });
    },
  };
}
