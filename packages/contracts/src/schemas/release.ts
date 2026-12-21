// Owner: M4 (Ownership.md). Release gates, manifest, export, candidates (FR-REL, Data.md §3.5).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { BandSchema, ChannelSchema, IsoUtcSchema, Sha256Schema } from "./common.js";

export const ReleaseGateStatusSchema = z.object({
  gate: z.number().int().min(1).max(7),
  name: z.string(),
  passed: z.boolean(),
  failureMessage: z.string().nullable(),
});
export type ReleaseGateStatus = z.infer<typeof ReleaseGateStatusSchema>;

export const ReleaseManifestSchema = z.object({
  releaseId: z.string(),
  displayId: z.string().regex(/^REL-\d+$/),
  campaignId: z.string(),
  campaignName: z.string(),
  assetDisplayId: z.string(),
  assetName: z.string(),
  versionNo: z.number().int().positive(),
  fileSha256: Sha256Schema,
  mime: z.string(),
  sizeBytes: z.number().int().positive(),
  approvalId: z.string(),
  approvalDisplayId: z.string(),
  approvingCheckerName: z.string(),
  packsPerCheck: z.object({
    logo: z.string(),
    brand: z.string(),
    mas: z.string(),
  }),
  modelsAndPrompts: z.array(
    z.object({
      checkType: z.string(),
      modelId: z.string(),
      promptVersion: z.string(),
    })
  ),
  finalBands: z.object({
    logo: BandSchema,
    brand: BandSchema,
    mas: BandSchema,
    overall: BandSchema,
  }),
  releasedById: z.string(),
  releasedByName: z.string(),
  releasedAtUtc: IsoUtcSchema,
  releasedAtSgt: z.string(),
});
export type ReleaseManifest = z.infer<typeof ReleaseManifestSchema>;

export const ReleaseExportFilesSchema = z.object({
  releasedAssetFileName: z.string(),
  releasedAssetUrl: z.string(),
  manifestJsonFileName: z.string(),
  manifestJsonUrl: z.string(),
  htmlSummaryFileName: z.string(),
  htmlSummaryUrl: z.string(),
});
export type ReleaseExportFiles = z.infer<typeof ReleaseExportFilesSchema>;

export const ReleaseRecordSchema = z.object({
  id: z.string(),
  displayId: z.string().regex(/^REL-\d+$/),
  versionId: z.string(),
  approvalId: z.string(),
  packIds: z.array(z.string()).min(1),
  sha256: Sha256Schema,
  releasedBy: z.string(),
  releasedAt: IsoUtcSchema,
  manifest: ReleaseManifestSchema,
  exportFiles: ReleaseExportFilesSchema,
});
export type ReleaseRecord = z.infer<typeof ReleaseRecordSchema>;

/** One row of the Released list on SCR-15 (bug report item 2). */
export const ReleaseListItemSchema = z.object({
  id: z.string(),
  displayId: z.string().regex(/^REL-\d+$/),
  versionId: z.string(),
  versionNo: z.number().int().positive(),
  assetId: z.string(),
  assetDisplayId: z.string(),
  assetName: z.string(),
  campaignId: z.string(),
  campaignName: z.string(),
  releasedByName: z.string(),
  releasedAt: IsoUtcSchema,
});
export type ReleaseListItem = z.infer<typeof ReleaseListItemSchema>;

export const ReleaseCandidateItemSchema = z.object({
  versionId: z.string(),
  displayRef: z.string(),
  assetName: z.string(),
  campaignId: z.string(),
  campaignName: z.string(),
  channel: ChannelSchema,
  isSuperseded: z.boolean(),
  approvalDisplayId: z.string(),
  approvingCheckerName: z.string(),
  approvedAt: IsoUtcSchema,
  gates: z.array(ReleaseGateStatusSchema).length(7),
  canRelease: z.boolean(),
  blockedReason: z.string().nullable(),
});
export type ReleaseCandidateItem = z.infer<typeof ReleaseCandidateItemSchema>;
