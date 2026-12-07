// Owner: M6 (Ownership.md). Guidelines, rules, rule packs (FR-RULE, Data.md §3.2).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { ChannelSchema, CheckTypeSchema, GuidelineKindSchema, GuidelineStatusSchema, IntentSchema, IsoUtcSchema, MarketSchema, RuleAppliesToSchema, RulePackStatusSchema, RuleSeveritySchema, RuleStatusSchema, Sha256Schema } from "./common.js";

export const GuidelineSchema = z.object({
  id: z.string(),
  code: z.string().min(1),
  title: z.string().min(1),
  versionLabel: z.string().min(1),
  kind: GuidelineKindSchema,
  language: z.enum(["vi", "en"]),
  fileName: z.string(),
  pageCount: z.number().int().min(1).max(200),
  sha256: Sha256Schema,
  ingestionStatus: GuidelineStatusSchema,
  createdBy: z.string(),
  createdAt: IsoUtcSchema,
});
export type Guideline = z.infer<typeof GuidelineSchema>;

export const RuleSchema = z.object({
  id: z.string(),
  guidelineId: z.string(),
  code: z.string().min(1),
  title: z.string().min(1),
  standardText: z.string().min(1),
  howToCheck: z.string(),
  testCase: z.string(),
  page: z.number().int().positive(),
  checkType: CheckTypeSchema,
  appliesTo: RuleAppliesToSchema,
  channels: z.array(ChannelSchema),
  intents: z.array(IntentSchema),
  severity: RuleSeveritySchema,
  overridable: z.boolean(),
  needsManual: z.boolean(),
  textMismatchFlag: z.boolean(),
  status: RuleStatusSchema,
  approvedBy: z.string().nullable(),
  approvedAt: IsoUtcSchema.nullable(),
});
export type Rule = z.infer<typeof RuleSchema>;

export const PackManifestRuleEntrySchema = z.object({
  ruleId: z.string(),
  code: z.string(),
  textHash: Sha256Schema,
});

export const RulePackSchema = z.object({
  id: z.string(),
  code: z.string().min(1),
  version: z.string().min(1),
  market: MarketSchema,
  channels: z.array(ChannelSchema).min(1),
  validFrom: IsoUtcSchema,
  validUntil: IsoUtcSchema.nullable(),
  status: RulePackStatusSchema,
  ruleIds: z.array(z.string()).min(1),
  manifest: z.object({
    rules: z.array(PackManifestRuleEntrySchema),
    qaCaseRefs: z.array(z.string()),
  }),
  publishedBy: z.string().nullable(),
  publishedAt: IsoUtcSchema.nullable(),
  revokedReason: z.string().nullable(),
});
export type RulePack = z.infer<typeof RulePackSchema>;
