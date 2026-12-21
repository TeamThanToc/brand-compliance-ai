// Owner: M2 (Ownership.md). Runs, results, findings, provider files, daily AI usage (Data.md §3.4, §3.6).
// check_result and finding are insert-only (app role INSERT/SELECT only plus a trigger, Data.md §4).
import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, index, integer, jsonb, pgSequence, pgTable, primaryKey, real, text, unique, uuid } from "drizzle-orm/pg-core";
import {
  CheckTypeSchema,
  FindingKindSchema,
  ResultBandSchema,
  RuleSeveritySchema,
  RunErrorCodeSchema,
  RunStatusSchema,
  ScoreGateSchema,
  UncertaintySchema,
} from "@bcai/contracts";
import { allOf, at, createdAt, id, oneOf, values } from "./_shared.js";
import { assetVersion } from "./assets.js";
import { rule, rulePack } from "./rules.js";

export const runDisplaySeq = pgSequence("run_display_seq", { startWith: 1 });

/** The rows are the job state; the queue only delivers work (ADR-015). */
export const checkRun = pgTable(
  "check_run",
  {
    id: id(),
    displayId: text("display_id")
      .notNull()
      .unique()
      .default(sql`('RUN-' || lpad(nextval('run_display_seq')::text, 4, '0'))`),
    versionId: uuid("version_id")
      .notNull()
      .references(() => assetVersion.id),
    checkType: text("check_type", { enum: values(CheckTypeSchema.options) }).notNull(),
    round: integer("round").notNull().default(1),
    status: text("status", { enum: values(RunStatusSchema.options) }).notNull().default("pending"),
    naReason: text("na_reason"),
    packId: uuid("pack_id").references(() => rulePack.id),
    attempts: integer("attempts").notNull().default(0),
    leaseUntil: at("lease_until"),
    errorCode: text("error_code", { enum: values(RunErrorCodeSchema.options) }),
    errorMessage: text("error_message"),
    createdAt: createdAt(),
    settledAt: at("settled_at"),
  },
  (t) => [
    unique("check_run_round_uq").on(t.versionId, t.checkType, t.round),
    check("check_run_type_ck", oneOf(t.checkType, CheckTypeSchema.options)),
    check("check_run_status_ck", oneOf(t.status, RunStatusSchema.options)),
    check("check_run_error_ck", sql`${t.errorCode} is null or ${oneOf(t.errorCode, RunErrorCodeSchema.options)}`),
    check("check_run_na_ck", sql`${t.status} <> 'na' or ${t.naReason} is not null`),
    index("check_run_status_lease_idx").on(t.status, t.leaseUntil),
    index("check_run_version_type_round_idx").on(t.versionId, t.checkType, t.round.desc()),
  ],
);

export const checkResult = pgTable(
  "check_result",
  {
    id: id(),
    runId: uuid("run_id")
      .notNull()
      .unique()
      .references(() => checkRun.id),
    versionId: uuid("version_id")
      .notNull()
      .references(() => assetVersion.id),
    checkType: text("check_type", { enum: values(CheckTypeSchema.options) }).notNull(),
    modelScore: integer("model_score").notNull(),
    finalScore: integer("final_score").notNull(),
    band: text("band", { enum: values(ResultBandSchema.options) }).notNull(),
    gatesApplied: text("gates_applied").array().notNull().default(sql`'{}'::text[]`),
    reason: text("reason").notNull(),
    uncertainty: text("uncertainty", { enum: values(UncertaintySchema.options) }).notNull(),
    modelId: text("model_id").notNull(),
    promptVersion: text("prompt_version").notNull(),
    schemaVersion: text("schema_version").notNull(),
    rawRef: text("raw_ref").notNull(),
    reused: boolean("reused").notNull().default(false),
    reusedFromResultId: uuid("reused_from_result_id"),
    /**
     * Allowed marks Check 01 relied on (`allowed_mark.id`), re-checked by release gate 6 (FR-REL-02).
     * Empty for Checks 02 and 03; null on results written before migration 0006 (Data.md v0.5).
     */
    marksReliedOn: uuid("marks_relied_on").array(),
    createdAt: createdAt(),
  },
  (t) => [
    check("check_result_scores_ck", sql`${t.modelScore} between 0 and 100 and ${t.finalScore} between 0 and 100`),
    /** Bands: PASS 71–100, REVIEW 31–70, FAIL 0–30 (SRS.md §1.5). */
    check(
      "check_result_band_ck",
      sql`(${t.band} = 'pass' and ${t.finalScore} >= 71) or (${t.band} = 'review' and ${t.finalScore} between 31 and 70) or (${t.band} = 'fail' and ${t.finalScore} <= 30)`,
    ),
    check("check_result_gates_ck", allOf(t.gatesApplied, ScoreGateSchema.options)),
    check("check_result_uncertainty_ck", oneOf(t.uncertainty, UncertaintySchema.options)),
    check("check_result_reuse_ck", sql`${t.reused} = (${t.reusedFromResultId} is not null)`),
    index("check_result_version_type_idx").on(t.versionId, t.checkType),
  ],
);

export const finding = pgTable(
  "finding",
  {
    id: id(),
    resultId: uuid("result_id")
      .notNull()
      .references(() => checkResult.id),
    kind: text("kind", { enum: values(FindingKindSchema.options) }).notNull(),
    ruleId: uuid("rule_id").references(() => rule.id),
    quote: text("quote"),
    quoteVerified: boolean("quote_verified").notNull().default(false),
    evidence: text("evidence"),
    page: integer("page"),
    /** Normalised box { x, y, width, height, label } with values in 0..1. */
    region: jsonb("region"),
    severity: text("severity", { enum: values(RuleSeveritySchema.options) }),
    confidence: real("confidence"),
  },
  (t) => [
    check("finding_kind_ck", oneOf(t.kind, FindingKindSchema.options)),
    check("finding_severity_ck", sql`${t.severity} is null or ${oneOf(t.severity, RuleSeveritySchema.options)}`),
    check("finding_confidence_ck", sql`${t.confidence} is null or ${t.confidence} between 0 and 1`),
    index("finding_result_idx").on(t.resultId),
    index("finding_rule_idx").on(t.ruleId),
  ],
);

/** Gemini Files API handle, shared by the three checks of a version (ADR-033). */
export const providerFile = pgTable(
  "provider_file",
  {
    versionId: uuid("version_id")
      .notNull()
      .references(() => assetVersion.id),
    provider: text("provider").notNull(),
    fileRef: text("file_ref").notNull(),
    uploadedAt: at("uploaded_at").notNull().defaultNow(),
    expiresAt: at("expires_at"),
    deletedAt: at("deleted_at"),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.provider] })],
);

/** Daily cap and pacing (FR-SCORE-11); read by the AI usage screen (FR-OPS-03). */
export const aiUsageDay = pgTable(
  "ai_usage_day",
  {
    day: date("day", { mode: "string" }).notNull(),
    provider: text("provider").notNull(),
    calls: integer("calls").notNull().default(0),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
    failures: integer("failures").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.provider] })],
);
