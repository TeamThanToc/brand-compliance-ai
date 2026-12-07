// Owner: Leader (Ownership.md). Approve readiness (FR-REVIEW-03, ADR-040, ADR-051) computed from a
// version detail. The prototype's fake server and the review screen use the same function, as the real
// API and UI will share packages/domain.
import type { Band, CheckType, VersionDetailResponse } from "@bcai/contracts";
import { BAND_LABEL, CHECK_LABEL, CHECK_NO, CHECK_ORDER } from "./copy";

export type Blocker =
  | { kind: "fail"; checkType: CheckType; message: string }
  | { kind: "na"; checkType: CheckType; message: string }
  | { kind: "manual"; checkType: CheckType; findingId: string; message: string }
  | { kind: "escalated"; message: string };

type Detail = Pick<VersionDetailResponse, "results" | "findings" | "decisions" | "effectiveBands" | "version">;

/** The newest result of each check (a reused result may come from an earlier round). */
export function latestResults(d: Pick<VersionDetailResponse, "results">) {
  const out: Partial<Record<CheckType, VersionDetailResponse["results"][number]>> = {};
  for (const r of d.results) {
    const cur = out[r.checkType];
    if (!cur || r.createdAt > cur.createdAt) out[r.checkType] = r;
  }
  return out;
}

/** manual_check findings of the newest results: the checklist the Checker must tick. */
export function manualFindings(d: Pick<VersionDetailResponse, "results" | "findings">) {
  const latest = latestResults(d);
  const ids = new Set(Object.values(latest).map((r) => r!.id));
  return d.findings
    .filter((f) => ids.has(f.resultId) && f.kind === "manual_check")
    .map((f) => ({ finding: f, checkType: d.results.find((r) => r.id === f.resultId)!.checkType }));
}

export function naConfirmed(d: Pick<VersionDetailResponse, "decisions">, ct: CheckType): boolean {
  return d.decisions.some((x) => x.kind === "confirm_na" && x.checkType === ct);
}

export function approvalBlockers(d: Detail, ticked: ReadonlySet<string>): Blocker[] {
  const out: Blocker[] = [];
  for (const ct of CHECK_ORDER) {
    const band = d.effectiveBands[ct];
    const name = `Check ${CHECK_NO[ct]} ${CHECK_LABEL[ct]}`;
    if (band === "fail") out.push({ kind: "fail", checkType: ct, message: `${name} is FAIL — override it or reject the version.` });
    if (band === "na" && !naConfirmed(d, ct)) out.push({ kind: "na", checkType: ct, message: `${name} is N/A — confirm N/A before approving.` });
  }
  for (const m of manualFindings(d))
    if (!ticked.has(m.finding.id))
      out.push({
        kind: "manual",
        checkType: m.checkType,
        findingId: m.finding.id,
        message: `Manual check ${m.finding.ruleCode ?? ""} not ticked (${CHECK_LABEL[m.checkType]}).`.replace("  ", " "),
      });
  if (d.version.escalated) out.push({ kind: "escalated", message: "The version is escalated — an Admin must resolve it first." });
  return out;
}

const RANK: Record<Exclude<Band, "na">, number> = { fail: 0, review: 1, pass: 2 };

/** Bands an override may move a check to (FAIL or REVIEW → a better band, FR-REVIEW-04). */
export function overrideTargets(band: Band | null): ("pass" | "review")[] {
  if (band !== "fail" && band !== "review") return [];
  return (["review", "pass"] as const).filter((b) => RANK[b] > RANK[band]);
}

export const bandText = (b: Band | null) => (b ? BAND_LABEL[b] : "—");
