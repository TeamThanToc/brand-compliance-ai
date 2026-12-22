import { requestDb } from "../../request-db.js";
// Owner: M4 (Ownership.md). Database reads behind the history routes (FR-HIST-02, FR-HIST-03; Data.md §6).
// routes.ts only talks to HistoryStore, so tests swap in an in-memory one.
import { and, asc, count, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { schema, type Db } from "@bcai/db";
import type { AuditOutcome, Role } from "@bcai/contracts";
import type { Bindings } from "../../env.js";
import { recordRefusal, type AuditContext, type AuditEventInput } from "./record.js";

/** One audit_event row with what the timeline needs from other tables. */
export interface HistoryRow {
  id: number;
  eventId: string;
  /** ISO 8601 UTC, e.g. `2026-12-01T02:00:00.000Z`. */
  at: string;
  actorId: string | null;
  actorName: string | null;
  actorRoles: string[];
  action: string;
  outcome: AuditOutcome;
  reason: string | null;
  campaignId: string | null;
  assetId: string | null;
  versionId: string | null;
  assetDisplayId: string | null;
  versionNo: number | null;
  fileSha256: string | null;
  runId: string | null;
  packRef: string | null;
  decisionId: string | null;
  releaseId: string | null;
  requestId: string;
  detail: Record<string, unknown>;
}

/** Filters of GET /api/campaigns/:campaignId/activity, already validated by the contract. */
export interface ActivityFilters {
  actorId?: string;
  action?: string;
  outcome?: AuditOutcome;
  assetId?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

export interface HistoryStore {
  /** The campaign that owns the version, or null when the version does not exist. */
  campaignOfVersion(versionId: string): Promise<string | null>;
  campaignExists(campaignId: string): Promise<boolean>;
  /** Roles the person holds in the campaign. Until M5's permission matrix lands (#6), read from campaign_member. */
  campaignRoles(campaignId: string, userId: string): Promise<Role[]>;
  /** Every row of the version, oldest first. */
  versionEvents(versionId: string): Promise<HistoryRow[]>;
  /** One page of the campaign's rows, newest first, and the number of rows that match. */
  campaignEvents(campaignId: string, filters: ActivityFilters): Promise<{ rows: HistoryRow[]; total: number }>;
  recordRefusal(ctx: AuditContext, input: AuditEventInput & { outcome: "denied" | "blocked" }): Promise<void>;
  close(): Promise<void>;
}

const { auditEvent: ae, user, asset, assetVersion, campaign, campaignMember } = schema;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const rowColumns = {
  id: ae.id,
  eventId: ae.eventId,
  at: sql<string>`to_char(${ae.at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
  actorId: ae.actorId,
  actorName: user.displayName,
  actorRoles: ae.actorRoles,
  action: ae.action,
  outcome: ae.outcome,
  reason: ae.reason,
  campaignId: ae.campaignId,
  assetId: ae.assetId,
  versionId: ae.versionId,
  assetDisplayId: asset.displayId,
  versionNo: assetVersion.versionNo,
  fileSha256: ae.fileSha256,
  runId: ae.runId,
  packRef: ae.packRef,
  decisionId: ae.decisionId,
  releaseId: ae.releaseId,
  requestId: ae.requestId,
  detail: ae.detail,
};

/** The WHERE clause of the activity filters (FR-HIST-03). */
export function activityWhere(campaignId: string, f: ActivityFilters): SQL | undefined {
  const action = f.action?.trim().toUpperCase();
  return and(
    eq(ae.campaignId, campaignId),
    f.actorId ? eq(ae.actorId, f.actorId) : undefined,
    // Substring match without LIKE, so "_" in action names is not a wildcard.
    action ? sql`position(${action} in ${ae.action}) > 0` : undefined,
    f.outcome ? eq(ae.outcome, f.outcome) : undefined,
    f.assetId ? eq(ae.assetId, f.assetId) : undefined,
    f.from ? gte(ae.at, f.from) : undefined,
    f.to ? lte(ae.at, f.to) : undefined,
  );
}

/** HistoryStore on Postgres. */
export function drizzleHistoryStore(db: Db, close: () => Promise<void> = async () => undefined): HistoryStore {
  const rows = () =>
    db
      .select(rowColumns)
      .from(ae)
      .leftJoin(user, eq(user.id, ae.actorId))
      .leftJoin(assetVersion, eq(assetVersion.id, ae.versionId))
      .leftJoin(asset, sql`${asset.id} = coalesce(${ae.assetId}, ${assetVersion.assetId})`);

  return {
    async campaignOfVersion(versionId) {
      if (!UUID.test(versionId)) return null;
      const r = await db
        .select({ campaignId: asset.campaignId })
        .from(assetVersion)
        .innerJoin(asset, eq(asset.id, assetVersion.assetId))
        .where(eq(assetVersion.id, versionId));
      return r[0]?.campaignId ?? null;
    },
    async campaignExists(campaignId) {
      if (!UUID.test(campaignId)) return false;
      const r = await db.select({ id: campaign.id }).from(campaign).where(eq(campaign.id, campaignId));
      return r.length > 0;
    },
    async campaignRoles(campaignId, userId) {
      if (!UUID.test(campaignId) || !UUID.test(userId)) return [];
      const r = await db
        .select({ role: campaignMember.role })
        .from(campaignMember)
        .where(and(eq(campaignMember.campaignId, campaignId), eq(campaignMember.userId, userId)));
      return r.map((x) => x.role);
    },
    async versionEvents(versionId) {
      if (!UUID.test(versionId)) return [];
      return (await rows().where(eq(ae.versionId, versionId)).orderBy(asc(ae.at), asc(ae.id))) as HistoryRow[];
    },
    async campaignEvents(campaignId, f) {
      if (!UUID.test(campaignId)) return { rows: [], total: 0 };
      if ((f.actorId && !UUID.test(f.actorId)) || (f.assetId && !UUID.test(f.assetId))) return { rows: [], total: 0 };
      const where = activityWhere(campaignId, f);
      const [page, total] = await Promise.all([
        rows()
          .where(where)
          .orderBy(desc(ae.at), desc(ae.id))
          .limit(f.pageSize)
          .offset((f.page - 1) * f.pageSize),
        db.select({ n: count() }).from(ae).where(where),
      ]);
      return { rows: page as HistoryRow[], total: total[0]?.n ?? 0 };
    },
    async recordRefusal(ctx, input) {
      await recordRefusal(db, ctx, input);
    },
    close,
  };
}

/** Opens a store for one request; the route closes it. */
export function openHistoryStore(env: Bindings | undefined): HistoryStore {
  if (!env?.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = requestDb(env);
  return drizzleHistoryStore(db, close);
}
