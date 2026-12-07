// Owner: M3 (Ownership.md). Decisions (Data.md §3.5). Insert-only.
// Triggers owned by M3 (custom migrations): actor ≠ preparer (FR-ROLE-04 with M5);
// approve only without a standing FAIL, with every N/A confirmed, manual checks ticked, not escalated.
// The Admin rejection of an approved version (FR-REL-07) is owned by M4 and shares this table.
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgSequence, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { ActorRoleSchema, BandSchema, CheckTypeSchema, DecisionKindSchema } from "@bcai/contracts";
import { createdAt, id, oneOf, values } from "./_shared.js";
import { user } from "./auth.js";
import { assetVersion } from "./assets.js";

export const approvalDisplaySeq = pgSequence("approval_display_seq", { startWith: 1 });
export const decisionDisplaySeq = pgSequence("decision_display_seq", { startWith: 1 });

export const decision = pgTable(
  "decision",
  {
    id: id(),
    /** `APR-013` for approvals (approval_display_seq), `DEC-…` for the others; set by the insert helper. */
    displayId: text("display_id").notNull().unique(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => assetVersion.id),
    kind: text("kind", { enum: values(DecisionKindSchema.options) }).notNull(),
    actorRole: text("actor_role", { enum: values(ActorRoleSchema.options) }).notNull(),
    checkType: text("check_type", { enum: values(CheckTypeSchema.options) }),
    fromBand: text("from_band", { enum: values(BandSchema.options) }),
    toBand: text("to_band", { enum: values(BandSchema.options) }),
    comment: text("comment"),
    evidenceR2Key: text("evidence_r2_key"),
    evidenceFileName: text("evidence_file_name"),
    /** Manual-check findings ticked at approval (P-02). */
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => user.id),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    check("decision_kind_ck", oneOf(t.kind, DecisionKindSchema.options)),
    check("decision_actor_role_ck", oneOf(t.actorRole, ActorRoleSchema.options)),
    check(
      "decision_override_ck",
      sql`${t.kind} <> 'override' or (${t.checkType} is not null and ${t.toBand} in ('pass', 'review') and ${t.comment} is not null and ${t.evidenceR2Key} is not null)`,
    ),
    check("decision_comment_ck", sql`${t.kind} not in ('reject', 'escalate', 'resolve_escalation') or ${t.comment} is not null`),
    check("decision_confirm_na_ck", sql`${t.kind} <> 'confirm_na' or ${t.checkType} is not null`),
    index("decision_version_created_idx").on(t.versionId, t.createdAt),
    index("decision_kind_type_created_idx").on(t.kind, t.checkType, t.createdAt),
  ],
);
