// Owner: M2 (Ownership.md). A rule set for evaluations: the NF-BG rules parsed in spike S4 (the reference answer,
// AI-ML.md §3.3) plus the FSG-03 passages a single asset can breach. Severities are the eval defaults until the
// published packs exist (M6, FR-RULE-05).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CheckType } from "@bcai/contracts";
import type { ScoringRule } from "@bcai/llm";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

interface ParsedRule {
  code: string;
  title: string;
  standard_text: string;
  how_to_check?: string;
}

const CHECK_OF_PREFIX: Record<string, CheckType | null> = { LG: "logo", VI: "brand", CH: "brand", AD: "brand", OP: null, RF: null };

/** FSG-03 passages scored by Check 03 (AI-ML.md §3.2), summarised for evaluation only. */
const FSG03: ScoringRule[] = [
  {
    id: "eval-fsg-5.3",
    code: "FSG-03-5.3",
    title: "Not misleading on its own; key risks and conditions prominent",
    checkType: "mas",
    status: "approved",
    appliesTo: "asset",
    channels: [],
    intents: [],
    severity: "major",
    needsManual: false,
    standardText: "The advertisement should not be misleading on its own, should present key risks and conditions legibly and prominently, and should not show benefits only.",
  },
];

export async function evalRules(): Promise<ScoringRule[]> {
  const parsed = JSON.parse(await readFile(path.join(REPO, "spikes/results/s4-rules-parsed.json"), "utf8")) as { rules: ParsedRule[] };
  const nf = parsed.rules.flatMap((r): ScoringRule[] => {
    const checkType = CHECK_OF_PREFIX[r.code.split("-")[1] ?? ""];
    if (!checkType) return [];
    return [
      {
        id: `eval-${r.code}`,
        code: r.code,
        title: r.title,
        checkType,
        status: "approved",
        appliesTo: "asset",
        channels: [],
        intents: [],
        severity: r.code === "NF-LG-09" ? "blocking" : "major",
        needsManual: r.code === "NF-LG-04",
        standardText: r.standard_text,
        howToCheck: r.how_to_check ?? null,
      },
    ];
  });
  return [...nf, ...FSG03];
}
