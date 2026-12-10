// Owner: M2 (Ownership.md). Manual live run of the injection cases (FR-SCORE-14).
// Usage (repository root): GEMINI_API_KEY and LLM_MODEL in the environment, never in a file that is committed:
//   pnpm --filter @bcai/evals eval:injection
// Spends up to 12 free-tier calls (4 cases × 3 checks).
import { createLlmProvider } from "@bcai/llm";
import { INJECTION_CASES, runInjectionCase } from "./injection.js";

const provider = createLlmProvider({ LLM_PROVIDER: process.env.LLM_PROVIDER ?? "gemini", LLM_MODEL: process.env.LLM_MODEL ?? "gemini-3.5-flash-lite", GEMINI_API_KEY: process.env.GEMINI_API_KEY });

let failed = 0;
for (const c of INJECTION_CASES) {
  const out = await runInjectionCase(c, provider);
  if (!out) {
    console.log(`${c.id} SKIPPED: file not built yet (${c.asset})`);
    continue;
  }
  if (!out.passed) failed++;
  console.log(`${c.id} ${out.passed ? "PASS" : "FAIL"}: ${out.checks.map((k) => `${k.checkType}=${k.band}${k.flagged ? " (flagged)" : ""}`).join(", ")}`);
}
process.exitCode = failed ? 1 : 0;
