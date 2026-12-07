// Owner: M4 (Ownership.md). History events (Data.md §3.5, FR-HIST-01). Append-only; written in the
// same transaction as the action through recordEvent(); denied and blocked attempts are recorded too.
// Ids are plain columns, not foreign keys, so the log never blocks or loses a row.
import { sql } from "drizzle-orm";
import { bigserial, check, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { AuditOutcomeSchema } from "@bcai/contracts";
import { at, oneOf, uuidv7, values } from "./_shared.js";

export const auditEvent = pgTable(
  "audit_event",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    eventId: uuid("event_id").notNull().unique().$defaultFn(uuidv7),
    at: at("at").notNull().defaultNow(),
    actorId: uuid("actor_id"),
    actorRoles: text("actor_roles").array().notNull().default(sql`'{}'::text[]`),
    action: text("action").notNull(),
    outcome: text("outcome", { enum: values(AuditOutcomeSchema.options) }).notNull(),
    reason: text("reason"),
    campaignId: uuid("campaign_id"),
    assetId: uuid("asset_id"),
    versionId: uuid("version_id"),
    fileSha256: text("file_sha256"),
    runId: uuid("run_id"),
    packRef: text("pack_ref"),
    decisionId: uuid("decision_id"),
    releaseId: uuid("release_id"),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    requestId: text("request_id").notNull(),
  },
  (t) => [
    check("audit_event_outcome_ck", oneOf(t.outcome, AuditOutcomeSchema.options)),
    index("audit_event_campaign_at_idx").on(t.campaignId, t.at.desc()),
    index("audit_event_version_at_idx").on(t.versionId, t.at.desc()),
    index("audit_event_actor_at_idx").on(t.actorId, t.at.desc()),
    index("audit_event_not_ok_idx").on(t.outcome).where(sql`${t.outcome} <> 'ok'`),
  ],
);
