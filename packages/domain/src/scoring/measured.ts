// Owner: M2 (Ownership.md). Pixel rules are measured in the Maker's browser at Submit, and code draws the
// conclusion: a measured breach is a FAIL, a rule nobody measured is a REVIEW (ADR-071, refines ADR-040).
// Pure: which rules count comes from the run's pack, never from a campaign or file name.
import type { Channel, CheckType, Measurement, RuleSeverity } from "@bcai/contracts";
import type { ScoringRule } from "./runs.js";

/** The rules the browser can measure (apps/web/src/lib/measure-page.ts). */
export const MEASURED_RULE_CODES = ["NF-LG-03", "NF-LG-04", "NF-LG-11", "NF-VI-01", "NF-VI-03"] as const;
export type MeasuredRuleCode = (typeof MEASURED_RULE_CODES)[number];
export type MeasurementResult = Measurement["result"];

/** Width at which an asset is seen, in CSS px. A channel without one cannot be measured (`SRS.md` P-01 applies). */
export const DISPLAY_WIDTH: Partial<Record<Channel, number>> = { social: 360, web: 1200 };

/** A finding made by code: a breach cites the rule's own text, so its quote is verified by construction. */
export interface MeasuredFinding {
  kind: "violation" | "manual_check";
  ruleId: string;
  ruleCode: string;
  quote: string | null;
  quoteVerified: boolean;
  evidence: string;
  page: number;
  region: { x: number; y: number; width: number; height: number; label: string };
  severity: RuleSeverity;
  confidence: number;
  measured: true;
}

export const isMeasuredRule = (code: string) => (MEASURED_RULE_CODES as readonly string[]).includes(code);

/**
 * What the measurements mean for one check. `rules` are the rules of that check that apply to the version.
 * Each page must have been read for each measured rule; a missing or unreadable page asks the Checker to measure.
 */
export function applyMeasurements(input: {
  checkType: CheckType;
  channel: Channel;
  pageCount: number;
  rules: readonly ScoringRule[];
  measurements: readonly Measurement[];
}): { findings: MeasuredFinding[]; /** Rules that code has decided on every page; the model is not asked about them. */ decided: string[] } {
  const findings: MeasuredFinding[] = [];
  const decided: string[] = [];
  if (!DISPLAY_WIDTH[input.channel]) return { findings, decided };

  for (const rule of input.rules) {
    if (rule.checkType !== input.checkType || !isMeasuredRule(rule.code)) continue;
    const pages = Array.from({ length: Math.max(1, input.pageCount) }, (_, i) => {
      const read = input.measurements.filter((m) => m.rule === rule.code && m.page === i + 1);
      // Two answers for one page: the worst one counts.
      return { page: i + 1, read: read.find((m) => m.result === "fail") ?? read.find((m) => m.result === "unknown") ?? read[0] };
    });
    const base = { ruleId: rule.id, ruleCode: rule.code, severity: rule.severity, confidence: 1, measured: true as const };
    const whole = (page: number) => ({ x: 0, y: 0, width: 1, height: 1, label: `Page ${page}` });

    for (const { page, read } of pages) {
      if (read?.result !== "fail") continue;
      findings.push({ ...base, kind: "violation", quote: rule.standardText, quoteVerified: true, evidence: `Measured: ${read.evidence}`, page, region: whole(page) });
    }
    const open = pages.filter((p) => !p.read || p.read.result === "unknown");
    const [first] = open;
    if (first) {
      const list = open.map((p) => p.page).join(", ");
      const why = first.read ? first.read.evidence : "The browser sent no measurement.";
      findings.push({
        ...base, kind: "manual_check", quote: null, quoteVerified: false, page: first.page, region: whole(first.page),
        evidence: `Not measured on page${open.length === 1 ? "" : "s"} ${list}: ${why} Measure ${rule.code} on the original at its display size.`,
      });
    } else decided.push(rule.code);
  }
  return { findings, decided };
}

/** Same measurements, same text: part of what makes two results interchangeable (FR-SCORE-12). */
export function measurementsKeyOf(measurements: readonly Measurement[]): string {
  return JSON.stringify(measurements.map((m) => [m.rule, m.page, m.result, m.evidence]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}
