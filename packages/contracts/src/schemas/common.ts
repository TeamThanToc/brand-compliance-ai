// Owner: Leader (Ownership.md). Shared enums, error shape and value types (SRS.md §1.5, Data.md).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";

export const OrgRoleSchema = z.enum(["member", "org_admin"]);
export type OrgRole = z.infer<typeof OrgRoleSchema>;

export const RoleSchema = z.enum(["maker", "checker", "admin"]);
export type Role = z.infer<typeof RoleSchema>;

export const ChannelSchema = z.enum(["social", "web", "email", "print", "event"]);
export type Channel = z.infer<typeof ChannelSchema>;

export const IntentSchema = z.enum(["brand_identity", "education", "product_offer", "unclear"]);
export type Intent = z.infer<typeof IntentSchema>;

export const MarketSchema = z.literal("SG");
export type Market = z.infer<typeof MarketSchema>;

export const CampaignStatusSchema = z.enum(["active", "locked", "archived"]);
export type CampaignStatus = z.infer<typeof CampaignStatusSchema>;

export const VersionStatusSchema = z.enum([
  "draft",
  "discarded",
  "scoring",
  "scoring_failed",
  "in_review",
  "approved",
  "rejected",
  "released",
]);
export type VersionStatus = z.infer<typeof VersionStatusSchema>;

export const CheckTypeSchema = z.enum(["logo", "brand", "mas"]);
export type CheckType = z.infer<typeof CheckTypeSchema>;

export const RunStatusSchema = z.enum(["pending", "running", "succeeded", "failed", "na"]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const BandSchema = z.enum(["pass", "review", "fail", "na"]);
export type Band = z.infer<typeof BandSchema>;

export const ResultBandSchema = z.enum(["pass", "review", "fail"]);
export type ResultBand = z.infer<typeof ResultBandSchema>;

export const ScoreGateSchema = z.enum(["G1", "G2", "G3", "G4", "G5", "G6", "G7"]);
export type ScoreGate = z.infer<typeof ScoreGateSchema>;

export const FindingKindSchema = z.enum([
  "violation",
  "missing_evidence",
  "manual_check",
  "suspected_injection",
  "unreadable",
]);
export type FindingKind = z.infer<typeof FindingKindSchema>;

export const RuleSeveritySchema = z.enum(["blocking", "major", "minor"]);
export type RuleSeverity = z.infer<typeof RuleSeveritySchema>;

export const UncertaintySchema = z.enum(["low", "medium", "high"]);
export type Uncertainty = z.infer<typeof UncertaintySchema>;

export const DecisionKindSchema = z.enum([
  "approve",
  "reject",
  "override",
  "escalate",
  "resolve_escalation",
  "confirm_na",
]);
export type DecisionKind = z.infer<typeof DecisionKindSchema>;

export const ActorRoleSchema = z.enum(["checker", "admin"]);
export type ActorRole = z.infer<typeof ActorRoleSchema>;

export const RuleAppliesToSchema = z.enum(["asset", "process"]);
export type RuleAppliesTo = z.infer<typeof RuleAppliesToSchema>;

export const RuleStatusSchema = z.enum(["draft", "approved", "retired"]);
export type RuleStatus = z.infer<typeof RuleStatusSchema>;

export const RulePackStatusSchema = z.enum(["draft", "published", "revoked"]);
export type RulePackStatus = z.infer<typeof RulePackStatusSchema>;

export const GuidelineKindSchema = z.enum(["brand", "regulation"]);
export type GuidelineKind = z.infer<typeof GuidelineKindSchema>;

export const GuidelineStatusSchema = z.enum([
  "pending",
  "extracting",
  "in_review",
  "approved",
  "failed",
]);
export type GuidelineStatus = z.infer<typeof GuidelineStatusSchema>;

export const NotificationKindSchema = z.enum([
  "version_scored",
  "scoring_failed",
  "version_rejected",
  "version_escalated",
  "escalation_resolved",
  "version_approved",
  "approval_superseded",
  "version_released",
]);
export type NotificationKind = z.infer<typeof NotificationKindSchema>;

export const EmailStatusSchema = z.enum(["pending", "sent", "failed", "none"]);
export type EmailStatus = z.infer<typeof EmailStatusSchema>;

export const AuditOutcomeSchema = z.enum(["ok", "denied", "blocked"]);
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>;

export const RunErrorCodeSchema = z.enum([
  "timeout",
  "rate_limited",
  "provider_error",
  "invalid_output",
  "upload_failed",
  "blocked",
  "quota_reached",
  "file_mismatch",
]);
export type RunErrorCode = z.infer<typeof RunErrorCodeSchema>;

export const ApiErrorCodeSchema = z.enum([
  "VALIDATION_FAILED",
  "FILE_TYPE",
  "FILE_TOO_LARGE",
  "TOO_MANY_PAGES",
  "HASH_MISMATCH",
  "VERSION_IN_FLIGHT",
  "CAMPAIGN_INACTIVE",
  "NO_PACK_FOR_CHANNEL",
  "INVALID_TRANSITION",
  "STALE_VERSION",
  "NOT_OVERRIDABLE",
  "GATE_BLOCKED",
  "SEPARATION_OF_DUTIES",
  "FORBIDDEN",
  "NOT_FOUND",
  "RATE_LIMITED",
  "INTERNAL",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string(),
  requestId: z.string(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const NormalizedRegionSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
  label: z.string(),
});
export type NormalizedRegion = z.infer<typeof NormalizedRegionSchema>;

export const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

export const IsoUtcSchema = z.string().datetime({ offset: true });

/** HTTP status of each error code (SRS.md §1.5). */
export const API_ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  FILE_TYPE: 415,
  FILE_TOO_LARGE: 413,
  TOO_MANY_PAGES: 400,
  HASH_MISMATCH: 400,
  VERSION_IN_FLIGHT: 409,
  CAMPAIGN_INACTIVE: 409,
  NO_PACK_FOR_CHANNEL: 409,
  INVALID_TRANSITION: 409,
  STALE_VERSION: 409,
  NOT_OVERRIDABLE: 409,
  GATE_BLOCKED: 409,
  SEPARATION_OF_DUTIES: 403,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  INTERNAL: 500,
} as const satisfies Record<ApiErrorCode, number>;

/** Upload limits (FR-ASSET-01, UX-UI.md §6.5). */
export const UPLOAD_LIMITS = {
  assetBytes: 20 * 1024 * 1024,
  assetPages: 20,
  evidenceBytes: 10 * 1024 * 1024,
  markBytes: 5 * 1024 * 1024,
  guidelineBytes: 50 * 1024 * 1024,
  guidelinePages: 200,
} as const;

export const IdSchema = z.string().min(1);
export const IdempotencyKeySchema = z.string().min(8).max(128);
