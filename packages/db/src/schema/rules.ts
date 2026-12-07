// Owner: M6 (Ownership.md). Guidelines, rules, rule packs (Data.md §3.2).
// Triggers owned by M6 (custom migrations): freeze standard_text once approved (FR-RULE-04);
// published packs immutable, status only published → revoked (FR-RULE-05, FR-RULE-06).
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import {
  ChannelSchema,
  CheckTypeSchema,
  GuidelineKindSchema,
  GuidelineStatusSchema,
  IntentSchema,
  RuleAppliesToSchema,
  RulePackStatusSchema,
  RuleSeveritySchema,
  RuleStatusSchema,
} from "@bcai/contracts";
import { allOf, at, createdAt, id, oneOf, values } from "./_shared.js";
import { user } from "./auth.js";

export const guideline = pgTable(
  "guideline",
  {
    id: id(),
    code: text("code").notNull(),
    title: text("title").notNull(),
    versionLabel: text("version_label").notNull(),
    kind: text("kind", { enum: values(GuidelineKindSchema.options) }).notNull(),
    language: text("language").notNull(),
    r2Key: text("r2_key").notNull(),
    sha256: text("sha256").notNull(),
    originalName: text("original_name").notNull(),
    pageTextsR2Key: text("page_texts_r2_key").notNull(),
    pageCount: integer("page_count").notNull(),
    ingestionStatus: text("ingestion_status", { enum: values(GuidelineStatusSchema.options) }).notNull().default("pending"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("guideline_code_version_uq").on(t.code, t.versionLabel),
    check("guideline_kind_ck", oneOf(t.kind, GuidelineKindSchema.options)),
    check("guideline_status_ck", oneOf(t.ingestionStatus, GuidelineStatusSchema.options)),
    check("guideline_language_ck", sql`${t.language} in ('vi', 'en')`),
  ],
);

export const rule = pgTable(
  "rule",
  {
    id: id(),
    guidelineId: uuid("guideline_id")
      .notNull()
      .references(() => guideline.id),
    code: text("code").notNull(),
    title: text("title").notNull(),
    standardText: text("standard_text").notNull(),
    howToCheck: text("how_to_check"),
    testCase: text("test_case"),
    page: integer("page").notNull(),
    checkType: text("check_type", { enum: values(CheckTypeSchema.options) }).notNull(),
    appliesTo: text("applies_to", { enum: values(RuleAppliesToSchema.options) }).notNull().default("asset"),
    channels: text("channels").array().notNull().default(sql`'{}'::text[]`),
    intents: text("intents").array().notNull().default(sql`'{}'::text[]`),
    severity: text("severity", { enum: values(RuleSeveritySchema.options) }).notNull(),
    overridable: boolean("overridable").notNull().default(true),
    needsManual: boolean("needs_manual").notNull().default(false),
    status: text("status", { enum: values(RuleStatusSchema.options) }).notNull().default("draft"),
    approvedBy: uuid("approved_by").references(() => user.id),
    approvedAt: at("approved_at"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("rule_guideline_code_uq").on(t.guidelineId, t.code),
    check("rule_check_type_ck", oneOf(t.checkType, CheckTypeSchema.options)),
    check("rule_applies_to_ck", oneOf(t.appliesTo, RuleAppliesToSchema.options)),
    check("rule_severity_ck", oneOf(t.severity, RuleSeveritySchema.options)),
    check("rule_status_ck", oneOf(t.status, RuleStatusSchema.options)),
    check("rule_channels_ck", allOf(t.channels, ChannelSchema.options)),
    check("rule_intents_ck", allOf(t.intents, IntentSchema.options)),
    check("rule_approved_ck", sql`${t.status} <> 'approved' or (${t.approvedBy} is not null and ${t.approvedAt} is not null)`),
    index("rule_guideline_status_type_idx").on(t.guidelineId, t.status, t.checkType),
    index("rule_channels_gin").using("gin", t.channels),
    index("rule_intents_gin").using("gin", t.intents),
  ],
);

export const rulePack = pgTable(
  "rule_pack",
  {
    id: id(),
    code: text("code").notNull(),
    version: text("version").notNull(),
    market: text("market").notNull().default("SG"),
    channels: text("channels").array().notNull(),
    validFrom: at("valid_from").notNull(),
    validUntil: at("valid_until"),
    status: text("status", { enum: values(RulePackStatusSchema.options) }).notNull().default("draft"),
    manifest: jsonb("manifest").notNull().default(sql`'{}'::jsonb`),
    publishedBy: uuid("published_by").references(() => user.id),
    publishedAt: at("published_at"),
    revokedReason: text("revoked_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("rule_pack_code_version_uq").on(t.code, t.version),
    check("rule_pack_status_ck", oneOf(t.status, RulePackStatusSchema.options)),
    check("rule_pack_channels_ck", allOf(t.channels, ChannelSchema.options)),
    check("rule_pack_version_ck", sql`${t.version} ~ '^[0-9]+[.][0-9]+[.][0-9]+$'`),
    check("rule_pack_revoked_reason_ck", sql`${t.status} <> 'revoked' or ${t.revokedReason} is not null`),
  ],
);

export const packRule = pgTable(
  "pack_rule",
  {
    packId: uuid("pack_id")
      .notNull()
      .references(() => rulePack.id),
    ruleId: uuid("rule_id")
      .notNull()
      .references(() => rule.id),
  },
  (t) => [primaryKey({ columns: [t.packId, t.ruleId] })],
);
