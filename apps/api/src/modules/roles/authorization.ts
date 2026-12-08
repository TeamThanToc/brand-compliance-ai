import { ApiFailure } from "../../errors.js";
import type { ApiErrorCode, DecisionKind, OrgRole, Role, VersionStatus } from "@bcai/contracts";
import {
  authorizeAction, decisionAction, separationDenial, type Action, type VersionActors,
} from "../../../../../packages/domain/src/roles/index.js";

import type { SqlExecutor } from "./database.js";
export type { SqlExecutor, TransactionalStore } from "./database.js";

export const ModuleError = ApiFailure;

export interface RequestActor {
  /** Taken from the verified session, never the request body. */
  userId: string;
  requestId: string;
}

export interface AuthorizedActor extends RequestActor {
  orgRole: OrgRole;
  roles: Role[];
}

export interface VersionScope extends VersionActors {
  versionId: string;
  campaignId: string;
  assetId: string;
  status: VersionStatus;
  approvedBy: string | null;
}

export interface DeniedAction {
  actor: AuthorizedActor;
  action: Action;
  code: "FORBIDDEN" | "SEPARATION_OF_DUTIES";
  reason: string;
  campaignId: string | null;
  version?: VersionScope;
}

export type RecordDenial = (denial: DeniedAction) => Promise<void>;

export function isDatabaseId(id: string): boolean {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
}

export function requireDatabaseId(id: string): void {
  if (!isDatabaseId(id)) throw new ModuleError("NOT_FOUND", "Resource not found.");
}

export async function getVersionScope(db: SqlExecutor, versionId: string): Promise<VersionScope> {
  requireDatabaseId(versionId);
  const { rows } = await db.query<VersionScope & Record<string, unknown>>(`
    SELECT v.id AS "versionId", a.campaign_id AS "campaignId", v.asset_id AS "assetId",
           v.prepared_by AS "preparedBy", v.status, approval.actor_id AS "approvedBy"
    FROM asset_version v JOIN asset a ON a.id = v.asset_id
    LEFT JOIN LATERAL (
      SELECT actor_id FROM decision WHERE version_id = v.id AND kind = 'approve'
      ORDER BY created_at DESC, id DESC LIMIT 1
    ) approval ON true
    WHERE v.id = $1`, [versionId]);
  if (!rows[0]) throw new ModuleError("NOT_FOUND", "Version not found.");
  return rows[0];
}

export async function getActor(
  db: SqlExecutor, session: RequestActor, campaignId: string | null,
): Promise<AuthorizedActor> {
  if (campaignId !== null) requireDatabaseId(campaignId);
  const result = await db.query<{ orgRole: OrgRole; roles: Role[]; campaignExists: boolean }>(
    `SELECT u.org_role AS "orgRole",
            ARRAY(SELECT cm.role FROM campaign_member cm
                  WHERE cm.user_id = u.id AND cm.campaign_id = $2) AS roles,
            EXISTS(SELECT 1 FROM campaign c WHERE c.id = $2) AS "campaignExists"
       FROM "user" u WHERE u.id = $1`, [session.userId, campaignId],
  );
  const actor = result.rows[0];
  if (!actor) throw new ModuleError("FORBIDDEN", "Sign in again.");
  if (campaignId && !actor.campaignExists) throw new ModuleError("NOT_FOUND", "Resource not found.");
  return { ...session, orgRole: actor.orgRole, roles: actor.roles };
}

async function check(
  db: SqlExecutor,
  session: RequestActor,
  campaignId: string | null,
  action: Action,
  recordDenied: RecordDenial,
  version?: VersionScope,
): Promise<AuthorizedActor> {
  const actor = await getActor(db, session, campaignId);
  const denied = authorizeAction(actor, action, version && { isPreparer: session.userId === version.preparedBy });
  if (denied === "NOT_FOUND") throw new ModuleError(denied, "Resource not found.");
  if (denied === "FORBIDDEN") {
    const reason = "Your role does not allow this action.";
    await recordDenied({ actor, action, campaignId, version, code: denied, reason });
    throw new ModuleError(denied, reason);
  }
  const reason = version && separationDenial(action, session.userId, version);
  if (reason) {
    await recordDenied({ actor, action, campaignId, version, code: "SEPARATION_OF_DUTIES", reason });
    throw new ModuleError("SEPARATION_OF_DUTIES", reason);
  }
  return actor;
}

type VersionAction = "version.edit" | "version.submit" | "version.discard" | "version.retry"
  | "review.decide" | "escalation.resolve" | "release.adminReject" | "release";

/**
 * Use an independent audit write for refusals so the calling transaction can roll back.
 * Resolve the campaign or version from the database before passing it into authorization.
 */
export function createAuthorizer(db: SqlExecutor, recordDenied: RecordDenial) {
  return {
    action: (session: RequestActor, campaignId: string | null, action: Exclude<Action, VersionAction>) =>
      check(db, session, campaignId, action, recordDenied),
    version: (session: RequestActor, version: VersionScope, action: VersionAction) =>
      check(db, session, version.campaignId, action, recordDenied, version),
    decision: (session: RequestActor, version: VersionScope, kind: DecisionKind) =>
      check(db, session, version.campaignId, decisionAction(kind, version.status), recordDenied, version),
  };
}
