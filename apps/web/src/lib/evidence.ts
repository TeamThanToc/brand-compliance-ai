// Owner: Leader (Ownership.md). Findings of a version's newest results and the evidence boxes drawn
// over the artwork (FR-SCORE-07, FR-REVIEW-10). Shared by SCR-10, SCR-11 and SCR-13.
import type { CheckType, Finding, VersionDetailResponse } from "@bcai/contracts";
import type { FindingHighlight } from "../components/ArtworkViewer";
import { CHECK_LABEL, CHECK_ORDER, FINDING_KIND_LABEL } from "./copy";
import { latestResults } from "./review-rules";

export interface CheckFinding {
  finding: Finding;
  checkType: CheckType;
}

/** Findings of the newest result of each check, in check order (01, 02, 03), worst first. */
export function latestFindings(d: Pick<VersionDetailResponse, "results" | "findings">): CheckFinding[] {
  const latest = latestResults(d);
  const checkOf = new Map(Object.values(latest).map((r) => [r!.id, r!.checkType]));
  const rank = { blocking: 0, major: 1, minor: 2 } as const;
  return d.findings
    .filter((f) => checkOf.has(f.resultId))
    .map((f) => ({ finding: f, checkType: checkOf.get(f.resultId)! }))
    .sort((a, b) => CHECK_ORDER.indexOf(a.checkType) - CHECK_ORDER.indexOf(b.checkType) || rank[a.finding.severity] - rank[b.finding.severity]);
}

export function findingTone(f: Finding): FindingHighlight["tone"] {
  if (f.kind === "suspected_injection") return "esc";
  if (f.kind === "manual_check") return "review";
  if (f.severity === "blocking") return "fail";
  if (f.severity === "major") return "review";
  return "info";
}

export function highlightsOf(items: CheckFinding[]): FindingHighlight[] {
  return items.map(({ finding: f }) => ({
    findingId: f.id,
    page: f.page,
    region: f.region,
    label: `${f.ruleCode ?? FINDING_KIND_LABEL[f.kind]} · ${f.region.label}`,
    tone: findingTone(f),
  }));
}

/** The heading beside a finding's rule code. Rule titles are not part of the version detail. */
export const ruleTitleOf = (f: Finding, ct: CheckType) => (f.ruleCode ? CHECK_LABEL[ct] : FINDING_KIND_LABEL[f.kind]);
