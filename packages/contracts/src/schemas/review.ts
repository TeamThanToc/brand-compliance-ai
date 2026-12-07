// Owner: M3 (Ownership.md). Decisions, review queue, escalations, override rate (FR-REVIEW, Data.md §3.5, §6).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { ActorRoleSchema, BandSchema, CheckTypeSchema, DecisionKindSchema, IsoUtcSchema, ResultBandSchema } from "./common.js";

export const DecisionSchema = z.object({
  id: z.string(),
  displayId: z.string().regex(/^(APR|DEC)-\d+$/),
  versionId: z.string(),
  kind: DecisionKindSchema,
  actorRole: ActorRoleSchema,
  checkType: CheckTypeSchema.nullable(),
  fromBand: BandSchema.nullable(),
  toBand: BandSchema.nullable(),
  comment: z.string().nullable(),
  evidenceFileName: z.string().nullable(),
  tickedManualFindingIds: z.array(z.string()),
  actorId: z.string(),
  idempotencyKey: z.string().min(1),
  createdAt: IsoUtcSchema,
});
export type Decision = z.infer<typeof DecisionSchema>;

export const ReviewQueueItemSchema = z.object({
  versionId: z.string(),
  displayRef: z.string(),
  assetId: z.string(),
  assetName: z.string(),
  campaignId: z.string(),
  campaignName: z.string(),
  reviewDeadline: IsoUtcSchema.nullable(),
  channel: z.string(),
  overallBand: BandSchema,
  checkBands: z.object({
    logo: BandSchema,
    brand: BandSchema,
    mas: BandSchema,
  }),
  escalated: z.boolean(),
  inReviewSince: IsoUtcSchema,
});
export type ReviewQueueItem = z.infer<typeof ReviewQueueItemSchema>;

export const EscalationItemSchema = z.object({
  versionId: z.string(),
  displayRef: z.string(),
  campaignId: z.string(),
  campaignName: z.string(),
  escalatedById: z.string(),
  escalatedByName: z.string(),
  comment: z.string(),
  escalatedAt: IsoUtcSchema,
});
export type EscalationItem = z.infer<typeof EscalationItemSchema>;

export const OverrideRateRowSchema = z.object({
  checkType: CheckTypeSchema,
  promptVersion: z.string(),
  packCode: z.string(),
  packVersion: z.string(),
  reviewedCount: z.number().int().nonnegative(),
  overrideCount: z.number().int().nonnegative(),
  overrideRatePercent: z.number().min(0).max(100),
});
export type OverrideRateRow = z.infer<typeof OverrideRateRowSchema>;

export const TopOverriddenRuleSchema = z.object({
  ruleCode: z.string(),
  ruleTitle: z.string(),
  overrideCount: z.number().int().positive(),
  decisionRefs: z.array(
    z.object({
      decisionId: z.string(),
      displayId: z.string(),
      versionId: z.string(),
      displayRef: z.string(),
    })
  ),
});
export type TopOverriddenRule = z.infer<typeof TopOverriddenRuleSchema>;

export const OverrideRateAnalyticsResponseSchema = z.object({
  rows: z.array(OverrideRateRowSchema),
  topRules: z.array(TopOverriddenRuleSchema),
});
export type OverrideRateAnalyticsResponse = z.infer<typeof OverrideRateAnalyticsResponseSchema>;
export type EffectiveBand = z.infer<typeof ResultBandSchema>;
