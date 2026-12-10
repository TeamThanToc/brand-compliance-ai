// Owner: Leader (Ownership.md), integration wiring. The roles and campaigns modules (M5) write history
// through two ports on plain SQL executors; M4's recordEvent() takes a Drizzle transaction. This adapter
// builds the row with M4's rules (buildAuditRow) and inserts it with the caller's executor, so the row
// commits or rolls back with the action (FR-HIST-01, Data.md §3.5). A refusal is written in its own
// transaction, because the action's transaction rolls back when the refusal is thrown.
import { getTableColumns } from "drizzle-orm";
import { schema, uuidv7 } from "@bcai/db";
import type { Bindings } from "./env.js";
import { withModuleDb, type SqlExecutor } from "./modules/roles/database.js";
import type { AuthorizedActor } from "./modules/roles/authorization.js";
import type { RoleHistory } from "./modules/roles/history.js";
// Same import as modules/history/record.ts: apps/api does not depend on @bcai/domain yet.
import { buildAuditRow, type AuditActorRole, type AuditEventInput } from "../../../packages/domain/src/history/index.js";

const columns = getTableColumns(schema.auditEvent);

function auditActor(actor: AuthorizedActor) {
  const roles: AuditActorRole[] = [...actor.roles];
  if (actor.orgRole === "org_admin") roles.push("org_admin");
  return { userId: actor.userId, roles };
}

async function insertRow(db: SqlExecutor, actor: AuthorizedActor, input: AuditEventInput) {
  const row: Record<string, unknown> = { ...buildAuditRow({ actor: auditActor(actor), requestId: actor.requestId }, input), eventId: uuidv7() };
  const keys = Object.keys(row).filter((key) => key in columns && row[key] !== undefined);
  const names = keys.map((key) => `"${columns[key as keyof typeof columns].name}"`);
  const values = keys.map((key) => (key === "detail" ? JSON.stringify(row[key]) : row[key]));
  await db.query(`INSERT INTO audit_event (${names.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})`, values);
}

/** "asset.create" → "ASSET_CREATE": a refused attempt is named after the guarded operation. */
const refusedName = (action: string) => action.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/\./g, "_").toUpperCase();

export function roleHistory(env: Bindings): RoleHistory {
  return {
    recordEvent: (tx, event) =>
      insertRow(tx, event.actor, {
        action: event.action,
        campaignId: event.campaignId,
        assetId: event.assetId ?? null,
        packRef: event.packRef ?? null,
        detail: event.detail,
      }),
    recordDenied: (denial) =>
      withModuleDb(env, (db) =>
        db.transaction((tx) =>
          insertRow(tx, denial.actor, {
            action: refusedName(denial.action),
            outcome: "denied",
            reason: denial.reason,
            campaignId: denial.campaignId,
            assetId: denial.version?.assetId ?? null,
            versionId: denial.version?.versionId ?? null,
            detail: { code: denial.code },
          }))),
  };
}
