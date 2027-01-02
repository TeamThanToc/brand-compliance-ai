// Owner: M2 (Ownership.md). The logos on the artwork against the register of allowed marks (ADR-073). The model only
// lists what it sees; code looks each mark up. Asked to conclude as well, it listed a bank's logo and still answered
// "no violation" in one try of six. Pure.
import type { ComparedFinding } from "./compared.js";
import { G1_MIN_CONFIDENCE } from "./gates.js";
import { normaliseText } from "./quotes.js";
import type { ScoringRule } from "./runs.js";

/** The brand this workspace reviews (one brand, ADR-022). A mark whose name holds this word is the brand's own. */
export const OWN_BRAND = "nera";
/** The rule on third-party marks. Not in the run's pack: no conclusion. */
const FOREIGN_MARK_RULE = "NF-LG-09";

type Region = ComparedFinding["region"];

/** One mark as the model listed it. */
export interface SeenMark {
  name: string | null;
  page: number;
  region: Omit<Region, "label"> & { label?: string | undefined };
  /** The label of the allowed mark the model says it is. */
  matched: string | null;
  confidence: number;
}

const wordsOf = (s: string): string[] => normaliseText(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const isOwn = (name: string) => wordsOf(name).includes(OWN_BRAND);

/** Whether `a` and `b` name the same mark: "PayNow" and "PayNow Singapore" do. */
function sameMark(a: string, b: string): boolean {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.length > 0 && few.every((w) => many.includes(w));
}

/**
 * One finding for every named mark that is not the brand's own and matches no allowed mark given to the check. A
 * clear one breaks NF-LG-09; one the model is unsure of is for the Checker. A mark without a name is gate G6's.
 */
export function foreignMarks(input: {
  seen: readonly SeenMark[];
  /** Labels of the allowed marks valid for this channel and day. */
  allowed: readonly string[];
  rules: readonly ScoringRule[];
}): ComparedFinding[] {
  const rule = input.rules.find((r) => r.checkType === "logo" && r.code === FOREIGN_MARK_RULE);
  if (!rule) return [];
  const done = new Set<string>();
  const findings: ComparedFinding[] = [];
  for (const m of [...input.seen].sort((a, b) => b.confidence - a.confidence)) {
    const name = m.name?.trim();
    if (!name || isOwn(name)) continue;
    if (input.allowed.some((label) => sameMark(label, name) || (m.matched !== null && sameMark(label, m.matched)))) continue;
    const key = `${m.page}:${wordsOf(name).join(" ")}`;
    if (done.has(key)) continue;
    done.add(key);
    const clear = m.confidence >= G1_MIN_CONFIDENCE;
    findings.push({
      kind: clear ? "violation" : "manual_check",
      ruleId: rule.id,
      ruleCode: rule.code,
      quote: clear ? rule.standardText : null,
      quoteVerified: clear,
      evidence: clear
        ? `Compared: the logo "${name}" is on page ${m.page}, and no allowed mark of the campaign covers it.`
        : `Confirm on the artwork: page ${m.page} may show the logo "${name}", and no allowed mark of the campaign covers it.`,
      page: m.page,
      region: { ...m.region, label: m.region.label?.trim() || name },
      severity: rule.severity,
      confidence: clear ? 1 : m.confidence,
      measured: true,
    });
  }
  return findings;
}

/** Whether a finding of the model says again what the lookup found: the same rule and page, and the mark by name or place. */
export function repeatsForeignMark(
  finding: { ruleCode: string | null; page: number; evidence: string; artworkQuote: string | null; region: Omit<Region, "label"> },
  found: readonly ComparedFinding[],
): boolean {
  const said = new Set(wordsOf(`${finding.evidence} ${finding.artworkQuote ?? ""}`));
  return found.some((f) => {
    if (f.ruleCode !== finding.ruleCode || f.page !== finding.page) return false;
    const name = wordsOf(/the logo "(.+)"/u.exec(f.evidence)?.[1] ?? "");
    if (name.length > 0 && name.every((w) => said.has(w))) return true;
    const [a, b] = [f.region, finding.region];
    const overlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
    return overlap > 0.5 * Math.min(a.width * a.height, b.width * b.height);
  });
}
