// Owner: Leader (Ownership.md §5, the Worker wiring of @bcai/llm). Builds the configured provider for the
// Worker (ADR-022: provider and model come from configuration) and meters guideline calls via PacingStore.
import type { Db } from "@bcai/db";
import { createLimiter, createLlmProvider, LlmError, type LlmProvider } from "@bcai/llm";
import type { Bindings } from "../../env.js";
import { createPgPacingStore, pacingConfigOf } from "./pacing-store.js";

export type LlmPurpose = "scoring" | "guideline";

const DUMMY_RUN = {
  id: "guideline",
  versionId: "guideline",
  checkType: "brand" as const,
  round: 1,
  status: "running" as const,
  attempts: 1,
  leaseUntil: null,
  errorCode: null,
  createdAt: new Date(0),
  settledAt: null,
};

export function createWorkerLlmProvider(env: Bindings, db: Db, purpose: LlmPurpose): LlmProvider {
  const base = createLlmProvider(env);
  if (purpose === "scoring") return base;
  const config = pacingConfigOf(env);
  const limiter = createLimiter(config, { store: createPgPacingStore(db, config.slotTtlMs) });
  return {
    name: base.name,
    modelId: base.modelId,
    uploadFile: (input) => base.uploadFile(input),
    deleteFile: (ref, opts) => base.deleteFile(ref, opts),
    async generate(req) {
      await limiter.beforeCall!(DUMMY_RUN);
      try {
        const res = await base.generate(req);
        await limiter.afterCall!(DUMMY_RUN, { ok: true, inputTokens: res.usage.inputTokens, outputTokens: res.usage.outputTokens });
        return res;
      } catch (err) {
        const llmErr = err instanceof LlmError ? err : undefined;
        await limiter.afterCall!(DUMMY_RUN, { ok: false, inputTokens: 0, outputTokens: 0, error: llmErr });
        throw err;
      }
    },
  };
}
