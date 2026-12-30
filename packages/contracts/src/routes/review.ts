// Owner: M3 (Ownership.md). Review queue, decisions, escalations, override rate.
// The Admin rejection of an approved version (FR-REL-07, M4) is a decision of kind `reject`
// with actor role `admin`; M4 writes its rule in packages/domain and its trigger, M3 wires the route.
import { z } from "zod";
import { allow, defineRoutes } from "../route.js";
import {
  BandSchema,
  ChannelSchema,
  CheckTypeSchema,
  DecisionKindSchema,
  IdSchema,
  UPLOAD_LIMITS,
  VersionStatusSchema,
} from "../schemas/common.js";
import {
  DecisionSchema,
  EscalationItemSchema,
  OverrideRateAnalyticsResponseSchema,
  ReviewQueueItemSchema,
} from "../schemas/review.js";

export const SubmitDecisionInputSchema = z.object({
  kind: DecisionKindSchema,
  /** The status the screen showed; a different current status gives STALE_VERSION (FR-REVIEW-08). */
  expectedStatus: VersionStatusSchema,
  checkType: CheckTypeSchema.optional(),
  toBand: z.enum(["pass", "review"]).optional(),
  comment: z.string().max(2000).optional(),
  tickedManualFindingIds: z.array(IdSchema).optional(),
  /** Approve only: the measured rules the Checker confirms; the server refuses approval while one is missing. */
  confirmedRuleCodes: z.array(z.string().max(40)).max(200).optional(),
});

export const reviewRoutes = defineRoutes([
  {
    operationId: "listReviewQueue",
    method: "GET",
    path: "/api/review-queue",
    owner: "M3",
    fr: ["FR-REVIEW-01"],
    screens: ["SCR-12"],
    access: allow.signedIn,
    query: z.object({
      campaignId: IdSchema.optional(),
      channel: ChannelSchema.optional(),
      band: BandSchema.optional(),
      escalatedOnly: z.coerce.boolean().optional(),
    }),
    success: { status: 200, schema: z.array(ReviewQueueItemSchema) },
    errors: [],
  },
  {
    operationId: "submitDecision",
    method: "POST",
    path: "/api/versions/:versionId/decisions",
    owner: "M3",
    fr: ["FR-REVIEW-03", "FR-REVIEW-04", "FR-REVIEW-05", "FR-REVIEW-06", "FR-REVIEW-07", "FR-REVIEW-08", "FR-REL-07"],
    screens: ["SCR-13", "SCR-14", "SCR-15"],
    access: allow.roles("checker", "admin"),
    params: z.object({ versionId: IdSchema }),
    body: {
      kind: "multipart",
      maxBytes: UPLOAD_LIMITS.evidenceBytes,
      contentTypes: ["image/png", "image/jpeg", "application/pdf"],
      fileRequired: false,
      meta: SubmitDecisionInputSchema,
    },
    idempotent: true,
    success: { status: 201, schema: DecisionSchema },
    errors: ["INVALID_TRANSITION", "STALE_VERSION", "NOT_OVERRIDABLE", "SEPARATION_OF_DUTIES", "FILE_TYPE", "FILE_TOO_LARGE"],
  },
  {
    operationId: "listEscalations",
    method: "GET",
    path: "/api/escalations",
    owner: "M3",
    fr: ["FR-REVIEW-06"],
    screens: ["SCR-14"],
    access: allow.signedIn,
    success: { status: 200, schema: z.array(EscalationItemSchema) },
    errors: [],
  },
  {
    operationId: "getOverrideRateAnalytics",
    method: "GET",
    path: "/api/analytics/overrides",
    owner: "M3",
    fr: ["FR-REVIEW-09"],
    screens: ["SCR-23"],
    access: allow.signedIn,
    query: z.object({ campaignId: IdSchema.optional(), days: z.coerce.number().int().min(1).max(365).optional() }),
    success: { status: 200, schema: OverrideRateAnalyticsResponseSchema },
    errors: [],
  },
  {
    operationId: "getDecisionEvidence",
    method: "GET",
    path: "/api/decisions/:decisionId/evidence",
    owner: "M3",
    fr: ["FR-REVIEW-04"],
    screens: ["SCR-10", "SCR-13"],
    access: allow.member,
    params: z.object({ decisionId: IdSchema }),
    success: { status: 200, schema: null, contentType: "application/octet-stream" },
    errors: [],
  },
]);
