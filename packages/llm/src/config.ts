// Owner: M2 (Ownership.md). Builds the provider from configuration, so changing provider or model needs no code
// change (FR-SCORE-03, ADR-022). Keys come from Wrangler secrets or `.dev.vars`, never from code.
import { createGeminiProvider, type FetchLike } from "./gemini.js";
import type { LlmProvider } from "./provider.js";

export interface LlmEnv {
  LLM_PROVIDER?: string;
  LLM_MODEL?: string;
  GEMINI_API_KEY?: string;
}

export const LLM_PROVIDERS = ["gemini"] as const;

export function createLlmProvider(env: LlmEnv, deps: { fetch?: FetchLike } = {}): LlmProvider {
  const provider = env.LLM_PROVIDER ?? "gemini";
  const model = env.LLM_MODEL;
  if (!model) throw new Error("LLM_MODEL is not set");
  switch (provider) {
    case "gemini": {
      if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
      return createGeminiProvider({ apiKey: env.GEMINI_API_KEY, model, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
    }
    default:
      throw new Error(`LLM_PROVIDER "${provider}" is not supported (known: ${LLM_PROVIDERS.join(", ")})`);
  }
}
