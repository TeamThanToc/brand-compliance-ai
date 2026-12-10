// Owner: M4 (Ownership.md). An Admin rejects an approved version (FR-REL-07, ADR-038).
// M3's decision route (POST /api/versions/:versionId/decisions, submitDecision) calls
// adminRejectApproved() when the decision is a `reject` on an `approved` version (isAdminReject()).
import { and, eq, sql } from "drizzle-orm";
import { schema, uuidv7, type Db } from "@bcai/db";
import type { Decision, OrgRole, Role, VersionStatus } from "@bcai/contracts";
import { ApiFailure } from "../../errors.js";
import type { AuditActorRole, AuditContext, AuditEventInput, DbTx } from "../history/record.js";
import { recordEvent, recordRefusal } from "../history/record.js";
import { notifyInTx } from "../notifications/worker.js";
// apps/api does not depend on @bcai/domain yet (see modules/history/record.ts).
import { checkAdminReject, type AdminRejectCheck } from "../../../../../packages/domain/src/release/index.js";

export { isAdminReject } from "../../../../../packages/domain/src/release/index.js";

export interface LockedVersion {
  id: string;
  status: VersionStatus;
  preparedBy: string;
  sha256: string;
  assetId: string;
  campaignId: string;
}

export interface AdminRejectTx {
  /** The decision already made with this idempotency key, if any (FR-REVIEW-08). */
  decisionByKey(idempotencyKey: string): Promise<Decision | null>;
  /** Locks the version row; null when it does not exist. */
  lockVersion(versionId: string): Promise<LockedVersion | null>;
  /** `DEC-031`, from decision_display_seq. */
  nextDecisionDisplayId(): Promise<string>;
  insertDecision(d: Decision): Promise<void>;
  /** approved → rejected (final); the Maker may upload the next version. */
  setRejected(versionId: string): Promise<void>;
  recordEvent(ctx: AuditContext, input: AuditEventInput): Promise<void>;
  notifyRejected?(input: { decisionId: string; versionId: string; actorId: string; comment: string; appOrigin: string }): Promise<string[]>;
}

export interface AdminRejectStore {
  campaignOfVersion(versionId: string): Promise<string | null>;
  /** Until M5's permission matrix lands (#6), read from campaign_member. */
  campaignRoles(campaignId: string, userId: string): Promise<Role[]>;
  transaction<T>(work: (tx: AdminRejectTx) => Promise<T>): Promise<T>;
  recordRefusal(ctx: AuditContext, input: AuditEventInput & { outcome: "denied" }): Promise<void>;
}

export interface AdminRejectRequest {
  store: AdminRejectStore;
  actor: { userId: string; orgRole: OrgRole };
  requestId: string;
  versionId: string;
  input: { expectedStatus: VersionStatus; comment?: string | null; idempotencyKey: string };
  now: Date;
  appOrigin?: string;
  onEmailIds?: (ids: string[]) => void;
}

class Refused extends Error {
  constructor(
    readonly check: Extract<AdminRejectCheck, { ok: false }>,
    readonly version: LockedVersion,
  ) {
    super(check.message);
  }
}

/**
 * Rejects an approved version for an Admin who did not prepare it. In one transaction with the
 * version locked: a repeat with the same idempotency key returns the first decision; otherwise the
 * reject decision (actor role `admin`) is inserted, the version becomes `rejected` and
 * `ADMIN_REJECTED_APPROVED` is recorded. FORBIDDEN and SEPARATION_OF_DUTIES are recorded as denied.
 * @throws ApiFailure NOT_FOUND, FORBIDDEN, SEPARATION_OF_DUTIES, STALE_VERSION, INVALID_TRANSITION or VALIDATION_FAILED.
 */
export async function adminRejectApproved({ store, actor, requestId, versionId, input, now, appOrigin, onEmailIds }: AdminRejectRequest): Promise<Decision> {
  const campaignId = await store.campaignOfVersion(versionId);
  if (!campaignId) throw new ApiFailure("NOT_FOUND");
  const roles = await store.campaignRoles(campaignId, actor.userId);
  if (roles.length === 0 && actor.orgRole !== "org_admin") throw new ApiFailure("NOT_FOUND");
  const auditRoles: AuditActorRole[] = [...roles, ...(actor.orgRole === "org_admin" ? (["org_admin"] as const) : [])];
  const ctx: AuditContext = { actor: { userId: actor.userId, roles: auditRoles }, requestId };

  try {
    return await store.transaction(async (tx) => {
      const v = await tx.lockVersion(versionId);
      if (!v) throw new ApiFailure("NOT_FOUND");
      if (!roles.includes("admin")) {
        throw new Refused({ ok: false, code: "FORBIDDEN", message: "Only a campaign Admin can reject an approved version.", recordAs: "denied" }, v);
      }

      const earlier = await tx.decisionByKey(input.idempotencyKey);
      if (earlier && earlier.versionId === versionId && earlier.actorId === actor.userId && earlier.kind === "reject") return earlier;
      if (earlier) throw new ApiFailure("VALIDATION_FAILED", "This idempotency key was used for another decision.");

      const check = checkAdminReject({ version: v, actor: { userId: actor.userId, campaignRoles: roles }, expectedStatus: input.expectedStatus, comment: input.comment });
      if (!check.ok) throw new Refused(check, v);

      const decision: Decision = {
        id: uuidv7(),
        displayId: await tx.nextDecisionDisplayId(),
        versionId,
        kind: "reject",
        actorRole: check.actorRole,
        checkType: null,
        fromBand: null,
        toBand: null,
        comment: check.comment,
        evidenceFileName: null,
        tickedManualFindingIds: [],
        actorId: actor.userId,
        idempotencyKey: input.idempotencyKey,
        createdAt: now.toISOString(),
      };
      await tx.insertDecision(decision);
      await tx.setRejected(versionId);
      await tx.recordEvent(ctx, {
        action: "ADMIN_REJECTED_APPROVED",
        campaignId: v.campaignId,
        assetId: v.assetId,
        versionId,
        fileSha256: v.sha256,
        decisionId: decision.id,
        detail: { decisionDisplayId: decision.displayId },
      });
      const emailIds = await tx.notifyRejected?.({
        decisionId: decision.id,
        versionId,
        actorId: actor.userId,
        comment: check.comment,
        appOrigin: appOrigin ?? "https://app.local",
      });
      if (emailIds?.length) onEmailIds?.(emailIds);
      return decision;
    });
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    const { check, version: v } = err;
    if (check.recordAs === "denied") {
      await store.recordRefusal(ctx, {
        action: "ADMIN_REJECTED_APPROVED",
        outcome: "denied",
        reason: `${check.code}: ${check.message}`,
        campaignId: v.campaignId,
        assetId: v.assetId,
        versionId,
        fileSha256: v.sha256,
        detail: { errorCode: check.code },
      });
    }
    throw new ApiFailure(check.code, check.message);
  }
}

// ------------------------------------------------------------------ Postgres

const { assetVersion: v, asset, campaignMember, decision } = schema;

const decisionColumns = {
  id: decision.id,
  displayId: decision.displayId,
  versionId: decision.versionId,
  kind: decision.kind,
  actorRole: decision.actorRole,
  checkType: decision.checkType,
  fromBand: decision.fromBand,
  toBand: decision.toBand,
  comment: decision.comment,
  evidenceFileName: decision.evidenceFileName,
  detail: decision.detail,
  actorId: decision.actorId,
  idempotencyKey: decision.idempotencyKey,
  createdAt: sql<string>`to_char(${decision.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function adminRejectTx(tx: DbTx): AdminRejectTx {
  return {
    async decisionByKey(key) {
      const r = await tx.select(decisionColumns).from(decision).where(eq(decision.idempotencyKey, key));
      const d = r[0];
      if (!d) return null;
      const { detail, ...rest } = d;
      const ticked = (detail as { tickedManualFindingIds?: unknown }).tickedManualFindingIds;
      return { ...rest, tickedManualFindingIds: Array.isArray(ticked) ? (ticked as string[]) : [] };
    },
    async lockVersion(versionId) {
      const r = await tx
        .select({ id: v.id, status: v.status, preparedBy: v.preparedBy, sha256: v.sha256, assetId: asset.id, campaignId: asset.campaignId })
        .from(v)
        .innerJoin(asset, eq(asset.id, v.assetId))
        .where(eq(v.id, versionId))
        .for("update", { of: [v] });
      return r[0] ?? null;
    },
    async nextDecisionDisplayId() {
      const r = await tx.execute(sql`select 'DEC-' || lpad(nextval('decision_display_seq')::text, 3, '0') as id`);
      return (r.rows[0] as { id: string }).id;
    },
    async insertDecision(d) {
      await tx.insert(decision).values({
        id: d.id,
        displayId: d.displayId,
        versionId: d.versionId,
        kind: d.kind,
        actorRole: d.actorRole,
        comment: d.comment,
        actorId: d.actorId,
        idempotencyKey: d.idempotencyKey,
        createdAt: d.createdAt,
      });
    },
    async setRejected(versionId) {
      await tx
        .update(v)
        .set({ status: "rejected", escalated: false, statusChangedAt: sql`now()` })
        .where(and(eq(v.id, versionId), eq(v.status, "approved")));
    },
    recordEvent: async (ctx, input) => void (await recordEvent(tx, ctx, input)),
    notifyRejected: async ({ decisionId, versionId, actorId, comment, appOrigin }) => {
      const [row] = await tx.select({ displayId: asset.displayId, versionNo: v.versionNo })
        .from(v).innerJoin(asset, eq(asset.id, v.assetId)).where(eq(v.id, versionId));
      const ref = row ? `${row.displayId} v${row.versionNo}` : versionId;
      return notifyInTx(tx, appOrigin, {
        eventId: `admin-reject:${decisionId}`,
        kind: "version_rejected",
        versionId,
        actorId,
        title: "Version rejected",
        message: `${ref}: ${comment}`,
        comment,
      });
    },
  };
}

export function drizzleAdminRejectStore(db: Db): AdminRejectStore {
  return {
    async campaignOfVersion(versionId) {
      if (!UUID.test(versionId)) return null;
      const r = await db.select({ campaignId: asset.campaignId }).from(v).innerJoin(asset, eq(asset.id, v.assetId)).where(eq(v.id, versionId));
      return r[0]?.campaignId ?? null;
    },
    async campaignRoles(campaignId, userId) {
      const r = await db
        .select({ role: campaignMember.role })
        .from(campaignMember)
        .where(and(eq(campaignMember.campaignId, campaignId), eq(campaignMember.userId, userId)));
      return r.map((x) => x.role);
    },
    transaction: (work) => db.transaction((tx) => work(adminRejectTx(tx))),
    recordRefusal: async (ctx, input) => void (await recordRefusal(db, ctx, input)),
  };
}
