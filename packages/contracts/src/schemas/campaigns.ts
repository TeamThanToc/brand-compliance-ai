// Owner: M5 (Ownership.md). Campaigns, members and roles, pack mapping, allowed marks, overview (FR-CAMP, FR-ROLE, Data.md §3.1, §6).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { BandSchema, CampaignStatusSchema, ChannelSchema, IsoUtcSchema, MarketSchema, RoleSchema, Sha256Schema, VersionStatusSchema } from "./common.js";

export const CampaignSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  ownerId: z.string(),
  ownerName: z.string(),
  market: MarketSchema,
  reviewDeadline: IsoUtcSchema.nullable(),
  endsAt: IsoUtcSchema,
  status: CampaignStatusSchema,
  createdBy: z.string(),
  createdAt: IsoUtcSchema,
});
export type Campaign = z.infer<typeof CampaignSchema>;

export const CampaignMembershipSchema = z.object({
  campaignId: z.string(),
  userId: z.string(),
  roles: z.array(RoleSchema).min(1),
  grantedBy: z.string(),
  createdAt: IsoUtcSchema,
});
export type CampaignMembership = z.infer<typeof CampaignMembershipSchema>;

export const CampaignMemberSchema = z.object({
  userId: z.string(),
  displayName: z.string(),
  email: z.string().email(),
  roles: z.array(RoleSchema).min(1),
  grantedAt: IsoUtcSchema,
});
export type CampaignMember = z.infer<typeof CampaignMemberSchema>;

export const CampaignPackMappingSchema = z.object({
  campaignId: z.string(),
  channel: ChannelSchema,
  packId: z.string(),
  packCode: z.string(),
  packVersion: z.string(),
});
export type CampaignPackMapping = z.infer<typeof CampaignPackMappingSchema>;

export const AllowedMarkSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  label: z.string().min(1),
  ownerName: z.string().min(1),
  fileName: z.string().min(1),
  mime: z.enum(["image/png", "image/jpeg"]),
  sha256: Sha256Schema,
  channels: z.array(ChannelSchema).min(1),
  validFrom: IsoUtcSchema,
  validUntil: IsoUtcSchema,
  permissionRef: z.string().min(1),
  addedBy: z.string(),
  createdAt: IsoUtcSchema,
});
export type AllowedMark = z.infer<typeof AllowedMarkSchema>;

export const CampaignProgressCountsSchema = z.object({
  preparing: z.number().int().nonnegative(),
  scoring: z.number().int().nonnegative(),
  inReview: z.number().int().nonnegative(),
  approved: z.number().int().nonnegative(),
  released: z.number().int().nonnegative(),
  rejectedOrDiscarded: z.number().int().nonnegative(),
});
export type CampaignProgressCounts = z.infer<typeof CampaignProgressCountsSchema>;

export const CampaignOverviewItemSchema = z.object({
  assetId: z.string(),
  displayId: z.string(),
  name: z.string(),
  latestVersionId: z.string().nullable(),
  latestVersionNo: z.number().int().positive().nullable(),
  latestStatus: VersionStatusSchema.nullable(),
  channel: ChannelSchema.nullable(),
  overallBand: BandSchema.nullable(),
  preparerId: z.string().nullable(),
  preparerName: z.string().nullable(),
  lastChangedAt: IsoUtcSchema,
});
export type CampaignOverviewItem = z.infer<typeof CampaignOverviewItemSchema>;

export const CampaignOverviewResponseSchema = z.object({
  campaign: CampaignSchema,
  counts: CampaignProgressCountsSchema,
  assets: z.array(CampaignOverviewItemSchema),
});
export type CampaignOverviewResponse = z.infer<typeof CampaignOverviewResponseSchema>;
