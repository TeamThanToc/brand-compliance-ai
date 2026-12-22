// Owner: M6 (Ownership.md). AI usage for org admins (FR-OPS-03, Data.md §3.6).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";

export const AiUsageDaySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  provider: z.string(),
  modelId: z.string(),
  calls: z.number().int().nonnegative(),
  dailyCap: z.number().int().positive(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  failures: z.number().int().nonnegative(),
  failuresByCode: z
    .object({
      timeout: z.number().int().nonnegative(),
      rate_limited: z.number().int().nonnegative(),
      provider_error: z.number().int().nonnegative(),
      invalid_output: z.number().int().nonnegative(),
      upload_failed: z.number().int().nonnegative(),
      blocked: z.number().int().nonnegative(),
      quota_reached: z.number().int().nonnegative(),
      file_mismatch: z.number().int().nonnegative(),
    })
    .partial(),
  avgLatencySeconds: z.number().nonnegative(),
  p95LatencySeconds: z.number().nonnegative(),
});
export type AiUsageDay = z.infer<typeof AiUsageDaySchema>;

export const AiUsageStatusResponseSchema = z.object({
  today: AiUsageDaySchema,
  quotaReached: z.boolean(),
  last7Days: z.array(AiUsageDaySchema),
});
export type AiUsageStatusResponse = z.infer<typeof AiUsageStatusResponseSchema>;
