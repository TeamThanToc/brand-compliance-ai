// Owner: M2 (Ownership.md). Runs, results, findings, progress (FR-SCORE, Data.md §3.4).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { CheckTypeSchema, FindingKindSchema, IsoUtcSchema, NormalizedRegionSchema, ResultBandSchema, RuleSeveritySchema, RunErrorCodeSchema, RunStatusSchema, ScoreGateSchema, UncertaintySchema, VersionStatusSchema } from "./common.js";

export const CheckRunSchema = z.object({
  id: z.string(),
  displayId: z.string().regex(/^RUN-\d+$/),
  versionId: z.string(),
  checkType: CheckTypeSchema,
  round: z.number().int().positive(),
  status: RunStatusSchema,
  naReason: z.string().nullable(),
  packId: z.string(),
  attempts: z.number().int().nonnegative().max(3),
  errorCode: RunErrorCodeSchema.nullable(),
  errorMessage: z.string().nullable(),
  createdAt: IsoUtcSchema,
  settledAt: IsoUtcSchema.nullable(),
});
export type CheckRun = z.infer<typeof CheckRunSchema>;

export const CheckResultSchema = z.object({
  id: z.string(),
  runId: z.string(),
  versionId: z.string(),
  checkType: CheckTypeSchema,
  modelScore: z.number().int().min(0).max(100),
  finalScore: z.number().int().min(0).max(100),
  band: ResultBandSchema,
  gatesApplied: z.array(ScoreGateSchema),
  reason: z.string().min(1),
  scopeNote: z.string().nullable(),
  uncertainty: UncertaintySchema,
  modelId: z.string().min(1),
  promptVersion: z.string().min(1),
  schemaVersion: z.string().min(1),
  reused: z.boolean(),
  reusedFromResultId: z.string().nullable(),
  createdAt: IsoUtcSchema,
});
export type CheckResult = z.infer<typeof CheckResultSchema>;

export const FindingSchema = z.object({
  id: z.string(),
  resultId: z.string(),
  kind: FindingKindSchema,
  ruleId: z.string().nullable(),
  ruleCode: z.string().nullable(),
  quote: z.string().nullable(),
  quoteVerified: z.boolean(),
  evidence: z.string().min(1),
  page: z.number().int().positive(),
  region: NormalizedRegionSchema,
  severity: RuleSeveritySchema,
  confidence: z.number().min(0).max(1),
});
export type Finding = z.infer<typeof FindingSchema>;

export const ScoringProgressResponseSchema = z.object({
  versionId: z.string(),
  versionStatus: VersionStatusSchema,
  runs: z.array(CheckRunSchema),
  recommendedNextPollSeconds: z.number().int().positive().nullable(),
});
export type ScoringProgressResponse = z.infer<typeof ScoringProgressResponseSchema>;
