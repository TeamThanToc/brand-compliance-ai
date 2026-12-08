// Owner: Leader (Ownership.md §5, the Worker wiring of @bcai/llm). Builds the configured provider for the
// Worker (ADR-022: provider and model come from configuration).
// Not yet metered: the database-backed limiter (FR-SCORE-11, AI-ML.md §6) and usage telemetry are still to come.
import type { Db } from "@bcai/db";
import { createLlmProvider, type LlmProvider } from "@bcai/llm";
import type { Bindings } from "../../env.js";

export type LlmPurpose = "scoring" | "guideline";

export function createWorkerLlmProvider(env: Bindings, _db: Db, _purpose: LlmPurpose): LlmProvider {
  return createLlmProvider(env);
}
