// Owner: M4 (Ownership.md). History events (FR-HIST, Data.md §3.5).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { AuditOutcomeSchema, IsoUtcSchema, RoleSchema, Sha256Schema } from "./common.js";

export const AuditEventSchema = z.object({
  id: z.number().int().positive(),
  eventId: z.string(),
  at: IsoUtcSchema,
  atSgt: z.string(),
  actorId: z.string(),
  actorName: z.string(),
  actorRoles: z.array(RoleSchema.or(z.literal("org_admin")).or(z.literal("system"))),
  action: z.string().min(1),
  outcome: AuditOutcomeSchema,
  reason: z.string().nullable(),
  campaignId: z.string().nullable(),
  assetId: z.string().nullable(),
  versionId: z.string().nullable(),
  displayRef: z.string().nullable(),
  fileSha256: Sha256Schema.nullable(),
  runId: z.string().nullable(),
  packRef: z.string().nullable(),
  decisionId: z.string().nullable(),
  releaseId: z.string().nullable(),
  requestId: z.string().min(1),
  detail: z.record(z.string(), z.unknown()),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;
