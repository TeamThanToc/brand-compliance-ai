// Owner: M4 (Ownership.md). recordEvent(): one append-only history row in the same transaction as
// the action it records (FR-HIST-01, Data.md §3.5, Ownership.md §6). Every slot calls it.
//
//   await withEvent(db, auditContext(c, roles), { action: "VERSION_APPROVED", ...ids }, async (tx) => {
//     ... change state with tx ...
//   });
//
// History is always written; the `history.enabled` flag only hides the history screens and routes.
import type { Context } from "hono";
import { schema, uuidv7, type Db } from "@bcai/db";
import type { ApiErrorCode, AuditOutcome } from "@bcai/contracts";
import type { AppEnv } from "../../env.js";
import { ApiFailure } from "../../errors.js";
// apps/api does not depend on @bcai/domain yet, and packages/domain/src/index.ts does not export
// history; both belong to the leader. Switch to `@bcai/domain` once they do.
import {
  AuditEventError,
  buildAuditRow,
  type AuditActorRole,
  type AuditContext,
  type AuditEventInput,
} from "../../../../../packages/domain/src/history/index.js";

export { AuditEventError, SYSTEM_ACTOR, AUDIT_ACTIONS } from "../../../../../packages/domain/src/history/index.js";
export type { AuditAction, AuditActor, AuditActorRole, AuditContext, AuditEventInput } from "../../../../../packages/domain/src/history/index.js";

/** A Drizzle transaction on the app database. */
export type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface RecordedEvent {
  eventId: string;
}

/**
 * Writes one history row inside `tx`, the transaction of the action it records, so the row
 * exists exactly when the action does.
 * @throws AuditEventError when the row breaks a rule; the caller's transaction then rolls back.
 */
export async function recordEvent(tx: DbTx, ctx: AuditContext, input: AuditEventInput): Promise<RecordedEvent> {
  const row = buildAuditRow(ctx, input);
  const eventId = uuidv7();
  await tx.insert(schema.auditEvent).values({ ...row, eventId });
  return { eventId };
}

/** Refusals that are recorded, and their outcome (FR-HIST-01, NF-OP-02, NF-OP-08). Other errors leave no row. */
export const REFUSAL_OUTCOME: Partial<Record<ApiErrorCode, Exclude<AuditOutcome, "ok">>> = {
  FORBIDDEN: "denied",
  SEPARATION_OF_DUTIES: "denied",
  GATE_BLOCKED: "blocked",
};

/**
 * Records a denied or blocked attempt in its own transaction. Use it when the attempt is refused
 * before any transaction starts; withEvent() does it for refusals thrown inside the action.
 */
export async function recordRefusal(db: Db, ctx: AuditContext, input: AuditEventInput & { outcome: Exclude<AuditOutcome, "ok"> }): Promise<RecordedEvent> {
  return db.transaction((tx) => recordEvent(tx, ctx, input));
}

/**
 * Runs a state-changing action and writes its history row in one transaction.
 *
 * - `run` succeeds: the action and exactly one `ok` row commit together.
 * - `run` throws FORBIDDEN, SEPARATION_OF_DUTIES or GATE_BLOCKED (ApiFailure): the action rolls
 *   back, a `denied` or `blocked` row is written in its own transaction, and the error is rethrown.
 * - `run` throws anything else: the action rolls back and no row is written.
 *
 * @param event  the action and the ids known before it runs; also used for a refusal row.
 * @param more   ids known only after the action, e.g. the new decision id.
 */
export async function withEvent<T>(
  db: Db,
  ctx: AuditContext,
  event: AuditEventInput,
  run: (tx: DbTx) => Promise<T>,
  more?: (value: T) => Partial<AuditEventInput>,
): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      const value = await run(tx);
      await recordEvent(tx, ctx, { ...event, ...more?.(value), outcome: "ok" });
      return value;
    });
  } catch (err) {
    const outcome = err instanceof ApiFailure ? REFUSAL_OUTCOME[err.code] : undefined;
    if (err instanceof ApiFailure && outcome) {
      await recordRefusal(db, ctx, {
        ...event,
        outcome,
        reason: `${err.code}: ${err.message}`,
        detail: { ...event.detail, errorCode: err.code },
      });
    }
    throw err;
  }
}

/**
 * The actor and request id of the current request. `campaignRoles` are the roles the signed-in
 * person holds in the campaign the action is about (M5's permission matrix); org_admin is added
 * from the session.
 */
export function auditContext(c: Context<AppEnv>, campaignRoles: readonly AuditActorRole[] = []): AuditContext {
  const session = c.get("session");
  if (!session) throw new AuditEventError("auditContext() needs a signed-in person; use SYSTEM_ACTOR for the worker.");
  const roles: AuditActorRole[] = [...campaignRoles];
  if (session.orgRole === "org_admin") roles.push("org_admin");
  return { actor: { userId: session.userId, roles }, requestId: c.get("requestId") };
}
