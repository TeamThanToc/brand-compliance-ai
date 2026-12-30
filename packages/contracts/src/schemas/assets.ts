// Owner: M1 (Ownership.md). Assets, versions, claims and the version views (FR-ASSET, Data.md §3.3, §6).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { CampaignSchema } from "./campaigns.js";
import { BandSchema, ChannelSchema, CheckTypeSchema, IntentSchema, IsoUtcSchema, MarketSchema, RulePackStatusSchema, Sha256Schema, VersionStatusSchema } from "./common.js";
import { AuditEventSchema } from "./history.js";
import { DecisionSchema } from "./review.js";
import { CheckResultSchema, CheckRunSchema, FindingSchema } from "./scoring.js";

/** What the Maker's browser measured in the artwork, sent with Submit (ADR-071). */
export const MeasurementSchema = z.object({
  rule: z.string().regex(/^[A-Z0-9-]{1,40}$/),
  band: z.enum(["fail", "review"]),
  evidence: z.string().min(1).max(300),
  page: z.number().int().positive().max(1000),
});
/** The optional body of POST /api/versions/:versionId/submit. */
export const SubmitBodySchema = z.object({ measurements: z.array(MeasurementSchema).max(50).default([]) });

export const AssetSchema = z.object({
  id: z.string(),
  displayId: z.string().regex(/^AS-\d+$/),
  campaignId: z.string(),
  name: z.string().min(1),
  createdBy: z.string(),
  versionCounter: z.number().int().nonnegative(),
  createdAt: IsoUtcSchema,
});
export type Asset = z.infer<typeof AssetSchema>;

export const AssetVersionSchema = z.object({
  id: z.string(),
  assetId: z.string(),
  displayRef: z.string(), // e.g. "AS-101 v3"
  versionNo: z.number().int().positive(),
  status: VersionStatusSchema,
  fileName: z.string().min(1),
  sha256: Sha256Schema,
  mime: z.enum(["image/png", "image/jpeg", "application/pdf"]),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024),
  pageCount: z.number().int().positive().max(20),
  preparedBy: z.string(),
  createdAt: IsoUtcSchema,
  channel: ChannelSchema.nullable(),
  intent: IntentSchema.nullable(),
  market: MarketSchema,
  caption: z.string().max(2200).nullable(),
  landingUrl: z.string().url().startsWith("https://").nullable(),
  submittedAt: IsoUtcSchema.nullable(),
  escalated: z.boolean(),
  overallBand: BandSchema.nullable(),
  statusChangedAt: IsoUtcSchema,
});
export type AssetVersion = z.infer<typeof AssetVersionSchema>;

export const ClaimSchema = z.object({
  id: z.string(),
  displayId: z.string().regex(/^CLM-\d+$/),
  versionId: z.string(),
  text: z.string().min(1),
  sourceRef: z.string().min(1),
  sourceFileName: z.string().nullable(),
  limits: z.string().nullable(),
  validUntil: IsoUtcSchema.nullable(),
  location: z.string().nullable(),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const VersionSummarySchema = z.object({
  version: AssetVersionSchema,
  preparerName: z.string(),
  isLatest: z.boolean(),
  isSuperseded: z.boolean(),
});
export type VersionSummary = z.infer<typeof VersionSummarySchema>;

export const ClaimDiffSchema = z.object({
  status: z.enum(["added", "removed", "changed", "unchanged"]),
  displayId: z.string(),
  previousText: z.string().nullable(),
  currentText: z.string().nullable(),
});
export type ClaimDiff = z.infer<typeof ClaimDiffSchema>;

export const FindingDiffSchema = z.object({
  status: z.enum(["new", "resolved", "unchanged"]),
  checkType: CheckTypeSchema,
  ruleCode: z.string(),
  summary: z.string(),
});
export type FindingDiff = z.infer<typeof FindingDiffSchema>;

export const AssetWithVersionsResponseSchema = z.object({
  asset: AssetSchema,
  campaign: CampaignSchema,
  versions: z.array(VersionSummarySchema),
  canCreateNewVersion: z.boolean(),
  newVersionBlockedReason: z.string().nullable(),
});
export type AssetWithVersionsResponse = z.infer<typeof AssetWithVersionsResponseSchema>;

export const VersionPackRefSchema = z.object({
  id: z.string(),
  code: z.string(),
  version: z.string(),
  status: RulePackStatusSchema,
});
export type VersionPackRef = z.infer<typeof VersionPackRefSchema>;

export const VersionDetailResponseSchema = z.object({
  campaign: CampaignSchema,
  asset: AssetSchema,
  version: AssetVersionSchema,
  preparerName: z.string(),
  isLatest: z.boolean(),
  isSuperseded: z.boolean(),
  claims: z.array(ClaimSchema),
  runs: z.array(CheckRunSchema),
  results: z.array(CheckResultSchema),
  findings: z.array(FindingSchema),
  decisions: z.array(DecisionSchema),
  effectiveBands: z.object({
    logo: BandSchema.nullable(),
    brand: BandSchema.nullable(),
    mas: BandSchema.nullable(),
    overall: BandSchema.nullable(),
  }),
  historyPreview: z.array(AuditEventSchema),
  /** Every pack the version's runs used, revoked ones included (SCR-10; bug report item 12). */
  packs: z.array(VersionPackRefSchema).optional(),
  /** The release of a `released` version, else null (SCR-10 "View release"; bug report item 2). */
  releaseId: z.string().nullable().optional(),
  /** Rules the Checker must measure and confirm before approving (ADR-040). */
  measurements: z.array(z.object({ code: z.string(), text: z.string() })).optional(),
});
export type VersionDetailResponse = z.infer<typeof VersionDetailResponseSchema>;

export const VersionComparisonResponseSchema = z.object({
  previous: VersionDetailResponseSchema,
  current: VersionDetailResponseSchema,
  metadataChanges: z.array(
    z.object({
      field: z.enum(["channel", "intent", "caption", "landingUrl"]),
      previousValue: z.string().nullable(),
      currentValue: z.string().nullable(),
    })
  ),
  claimDiffs: z.array(ClaimDiffSchema),
  scoreDiffs: z.array(
    z.object({
      checkType: CheckTypeSchema,
      previousBand: BandSchema.nullable(),
      currentBand: BandSchema.nullable(),
      previousScore: z.number().nullable(),
      currentScore: z.number().nullable(),
    })
  ),
  findingDiffs: z.array(FindingDiffSchema),
  channelMatched: ChannelSchema.nullable(),
});
export type VersionComparisonResponse = z.infer<typeof VersionComparisonResponseSchema>;
