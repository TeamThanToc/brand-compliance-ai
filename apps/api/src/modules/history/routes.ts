// Owner: M4 (Ownership.md). Version history (FR-HIST-02, SCR-17) and campaign activity (FR-HIST-03, SCR-18).
// Behind the `history.enabled` flag. Readers outside the campaign get NOT_FOUND, so a campaign's
// existence is not revealed; denied and blocked rows are shown to Admins and org admins only.
import { Hono } from "hono";
import { historyRoutes, type AuditEvent } from "@bcai/contracts";
import type { AppEnv, Session } from "../../env.js";
import { bindRoute } from "../../bind.js";
import { fail } from "../../errors.js";
import { auditContext } from "./record.js";
import { openHistoryStore, type HistoryRow, type HistoryStore } from "./store.js";
// apps/api does not depend on @bcai/domain yet (see record.ts).
import { canReadCampaign, canViewActivity, displayRefOf, toSgt, visibleTo, type AuditActorRole, type HistoryReader } from "../../../../../packages/domain/src/history/index.js";

const FLAG = { flag: "history.enabled" };

/** The contract route with this operationId: bound by id, never by its position in the route list. */
function routeOf<Id extends (typeof historyRoutes)[number]["operationId"]>(id: Id) {
  const route = historyRoutes.find((r): r is Extract<(typeof historyRoutes)[number], { operationId: Id }> => r.operationId === id);
  if (!route) throw new Error(`No contract route ${id}`);
  return route;
}

/** A row as the contract shows it: Singapore time, actor name and the readable reference. */
export function toAuditEvent(r: HistoryRow): AuditEvent {
  return {
    id: r.id,
    eventId: r.eventId,
    at: r.at,
    atSgt: toSgt(r.at),
    actorId: r.actorId ?? "system",
    actorName: r.actorName ?? (r.actorId ? "Unknown user" : "System"),
    actorRoles: r.actorRoles as AuditActorRole[],
    action: r.action,
    outcome: r.outcome,
    reason: r.reason,
    campaignId: r.campaignId,
    assetId: r.assetId,
    versionId: r.versionId,
    displayRef: displayRefOf(r.assetDisplayId, r.versionId ? r.versionNo : null),
    fileSha256: r.fileSha256,
    runId: r.runId,
    packRef: r.packRef,
    decisionId: r.decisionId,
    releaseId: r.releaseId,
    requestId: r.requestId,
    detail: r.detail ?? {},
  };
}

async function withStore<T>(env: AppEnv["Bindings"] | undefined, run: (store: HistoryStore) => Promise<T>): Promise<T> {
  const store = openHistoryStore(env);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

async function readerOf(store: HistoryStore, session: Session, campaignId: string): Promise<HistoryReader> {
  return { orgRole: session.orgRole, campaignRoles: await store.campaignRoles(campaignId, session.userId) };
}

const app = new Hono<AppEnv>();

bindRoute(
  app,
  routeOf("listVersionHistory"),
  (c, { params, session }) =>
    withStore(c.env, async (store) => {
      const campaignId = await store.campaignOfVersion(params.versionId);
      if (!campaignId) return fail("NOT_FOUND");
      const reader = await readerOf(store, session!, campaignId);
      if (!canReadCampaign(reader)) return fail("NOT_FOUND");
      const events = (await store.versionEvents(params.versionId)).map(toAuditEvent);
      return c.json(visibleTo(reader, events));
    }),
  FLAG,
);

bindRoute(
  app,
  routeOf("listCampaignActivity"),
  (c, { params, query, session }) =>
    withStore(c.env, async (store) => {
      const { campaignId } = params;
      if (!(await store.campaignExists(campaignId))) return fail("NOT_FOUND");
      const reader = await readerOf(store, session!, campaignId);
      if (!canReadCampaign(reader)) return fail("NOT_FOUND");
      if (!canViewActivity(reader)) {
        // A refused attempt at a guarded action is recorded (FR-HIST-01).
        await store.recordRefusal(auditContext(c, reader.campaignRoles), {
          action: "ACTIVITY_VIEW",
          outcome: "denied",
          reason: "FORBIDDEN: Requires campaign role admin.",
          campaignId,
          detail: { errorCode: "FORBIDDEN" },
        });
        return fail("FORBIDDEN");
      }
      const { rows, total } = await store.campaignEvents(campaignId, query);
      return c.json({ items: rows.map(toAuditEvent), total, page: query.page, pageSize: query.pageSize });
    }),
  FLAG,
);

export default app;
