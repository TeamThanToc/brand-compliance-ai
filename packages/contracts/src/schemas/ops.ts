// Owner: Leader (Ownership.md). Health checks (FR-OPS-01).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { IsoUtcSchema } from "./common.js";

export const DeepHealthResponseSchema = z.object({
  ok: z.boolean(),
  checkedAt: IsoUtcSchema,
  checks: z.object({
    database: z.object({ ok: z.boolean(), latencyMs: z.number().nonnegative() }),
    r2: z.object({ ok: z.boolean(), latencyMs: z.number().nonnegative() }),
    llmProvider: z.object({ ok: z.boolean(), provider: z.string(), latencyMs: z.number().nonnegative() }),
  }),
});
export type DeepHealthResponse = z.infer<typeof DeepHealthResponseSchema>;

export const FeatureFlagsResponseSchema = z.object({
  flags: z.record(z.string(), z.boolean()),
});
export type FeatureFlagsResponse = z.infer<typeof FeatureFlagsResponseSchema>;
