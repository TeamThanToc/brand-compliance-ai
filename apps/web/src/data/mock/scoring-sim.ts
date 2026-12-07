// Owner: Leader (Ownership.md). Simulated AI scoring for the prototype: the three checks of a submitted
// version move pending → running → done over about ten seconds, so SCR-10's progress panel and its
// 2/4/8/15 s polling (FR-SCORE-13) can be seen. Results follow AI-ML.md §4.3 gates and bands.
import type { CheckResult, CheckType, Finding, RunErrorCode, ScoreGate } from "@bcai/contracts";
import { NOTICES, NOTIFICATION_TEXT, RUN_ERROR_MESSAGES } from "../../lib/copy";
import type { MockState, MockVersion, ScoringOutcome } from "./db";
import {
  assetOf,
  effectiveBands,
  latestRuns,
  membersWithRole,
  nextId,
  notify,
  nowIso,
  pad,
  record,
  versionRef,
  versionUrl,
} from "./core";

const CHECKS: CheckType[] = ["logo", "brand", "mas"];
/** Seconds after the run is created: [starts running, settles]. */
const TIMING: Record<CheckType, [number, number]> = { logo: [1, 4], brand: [2, 7], mas: [3, 10] };

export function packRefOf(s: MockState, packId: string): string {
  const p = s.rulePacks.find((x) => x.id === packId);
  return p ? `${p.code}@${p.version}` : packId;
}

/** Creates pending runs for the given checks (submit: all three; retry: the failed ones). */
export function startRuns(s: MockState, v: MockVersion, packId: string, checks: CheckType[], round: number): void {
  const created = nowIso();
  for (const checkType of checks) {
    s.seq.run += 1;
    s.runs.push({
      id: nextId(s, "run"),
      displayId: `RUN-${pad(s.seq.run, 4)}`,
      versionId: v.id,
      checkType,
      round,
      status: "pending",
      naReason: null,
      packId,
      attempts: 0,
      errorCode: null,
      errorMessage: null,
      createdAt: created,
      settledAt: null,
    });
  }
}

function band(score: number): "pass" | "review" | "fail" {
  return score >= 71 ? "pass" : score >= 31 ? "review" : "fail";
}

interface Template {
  modelScore: number;
  finalScore: number;
  gates: ScoreGate[];
  reason: string;
  uncertainty: "low" | "medium" | "high";
  findings: { kind: Finding["kind"]; ruleId: string; evidence: string; region: Finding["region"]; severity: Finding["severity"] }[];
}

/** "fail_all" is what a "FAIL 3 checks" Nera sample gets under the realistic setting. */
type Outcome = ScoringOutcome | "fail_all";

function template(check: CheckType, outcome: Outcome): Template {
  if (check === "logo") {
    if (outcome === "fail" || outcome === "fail_all")
      return {
        modelScore: 91,
        finalScore: 24,
        gates: ["G1"],
        reason: "An unpermitted third-party mark appears at the top-right corner of page 1.",
        uncertainty: "low",
        findings: [
          {
            kind: "violation",
            ruleId: "rul_nf_lg_09",
            evidence: "Third-party bank emblem at the top-right corner with no matching allowed mark.",
            region: { x: 0.7, y: 0.05, width: 0.2, height: 0.12, label: "Page 1, top-right corner" },
            severity: "blocking",
          },
        ],
      };
    return {
      modelScore: 88,
      finalScore: 88,
      gates: [],
      reason: "Only the Nera Finance primary mark appears; no foreign marks were found.",
      uncertainty: "low",
      findings: [],
    };
  }
  if (check === "brand") {
    if (outcome === "fail_all")
      return {
        modelScore: 74,
        finalScore: 28,
        gates: ["G1"],
        reason: "The headline rate has no condition or fee disclosure next to it, which NF-AD-05 requires.",
        uncertainty: "low",
        findings: [
          {
            kind: "violation",
            ruleId: "rul_nf_ad_05",
            evidence: "Headline offer \"0% FX fees\" is shown without its monthly cap or the fee that applies after it.",
            region: { x: 0.08, y: 0.2, width: 0.62, height: 0.14, label: "Page 1, offer headline" },
            severity: "blocking",
          },
        ],
      };
    if (outcome === "pass" || outcome === "fail")
      return {
        modelScore: 86,
        finalScore: 86,
        gates: [],
        reason: "Colours, type and layout follow NF-BG; claims carry their conditions.",
        uncertainty: "low",
        findings: [],
      };
    return {
      modelScore: 79,
      finalScore: 66,
      gates: ["G5"],
      reason: "Body text contrast on the lower panel is near the threshold; a person must confirm it on the final display.",
      uncertainty: "medium",
      findings: [
        {
          kind: "manual_check",
          ruleId: "rul_nf_vi_03",
          evidence: "Grey body text on the lime lower panel may fall below the contrast minimum.",
          region: { x: 0.08, y: 0.68, width: 0.84, height: 0.18, label: "Page 1, lower panel" },
          severity: "major",
        },
      ],
    };
  }
  if (outcome === "fail_all")
    return {
      modelScore: 69,
      finalScore: 22,
      gates: ["G1"],
      reason: "The key condition sits in small footnote text, so the offer is misleading when viewed on its own.",
      uncertainty: "low",
      findings: [
        {
          kind: "violation",
          ruleId: "rul_fsg_5_4",
          evidence: "The spend cap and eligibility appear only in the footnote at the bottom of page 1, far from the claim.",
          region: { x: 0.06, y: 0.86, width: 0.88, height: 0.09, label: "Page 1, footnote" },
          severity: "blocking",
        },
      ],
    };
  return {
    modelScore: 84,
    finalScore: 84,
    gates: [],
    reason: "Disclosures are prominent and the offer is not misleading when viewed on its own.",
    uncertainty: "low",
    findings: [],
  };
}

function settleRun(s: MockState, v: MockVersion, run: MockState["runs"][number]): void {
  const chosen: ScoringOutcome =
    run.round > 1 && s.demo.scoringOutcome !== "quota_reached" ? "realistic" : s.demo.scoringOutcome;
  // "Realistic" follows the sample file: the "FAIL 3 checks" Nera samples fail, the clean ones do not.
  const outcome: Outcome = chosen === "realistic" && run.round === 1 && /fail/i.test(v.fileName) ? "fail_all" : chosen;
  const at = nowIso();
  run.settledAt = at;
  const packRef = packRefOf(s, run.packId);

  // N/A: a brand-identity piece has no product, rate or claim for Check 03 (fixture run_104_1_3).
  if (run.checkType === "mas" && v.intent === "brand_identity") {
    run.status = "na";
    run.naReason = "No product, rate or claim (brand identity)";
    record(s, "system", "RUN_NA", { ...versionRef(s, v), runId: run.id, packRef, reason: run.naReason });
    return;
  }

  let error: RunErrorCode | null = null;
  if (outcome === "quota_reached") error = "quota_reached";
  else if (outcome === "timeout" && run.checkType === "brand") error = "timeout";

  const usage = s.aiUsage.today;
  if (error) {
    run.status = "failed";
    run.attempts = error === "timeout" ? 3 : 1;
    run.errorCode = error;
    run.errorMessage = RUN_ERROR_MESSAGES[error];
    usage.failures += 1;
    usage.failuresByCode[error] = (usage.failuresByCode[error] ?? 0) + 1;
    record(s, "system", "RUN_FAILED", { ...versionRef(s, v), runId: run.id, packRef, reason: error, detail: { errorCode: error } });
    return;
  }

  usage.calls += 1;
  const t = template(run.checkType, outcome);
  const result: CheckResult = {
    id: nextId(s, "res"),
    runId: run.id,
    versionId: v.id,
    checkType: run.checkType,
    modelScore: t.modelScore,
    finalScore: t.finalScore,
    band: band(t.finalScore),
    gatesApplied: t.gates,
    reason: t.reason,
    scopeNote: run.checkType === "mas" && (v.channel === "print" || v.channel === "event") ? NOTICES.fsgScope : null,
    uncertainty: t.uncertainty,
    modelId: usage.modelId,
    promptVersion: "p2",
    schemaVersion: "v1",
    reused: false,
    reusedFromResultId: null,
    createdAt: at,
  };
  s.results.push(result);
  for (const f of t.findings) {
    const rule = s.rules.find((r) => r.id === f.ruleId);
    s.findings.push({
      id: nextId(s, "fnd"),
      resultId: result.id,
      kind: f.kind,
      ruleId: rule?.id ?? null,
      ruleCode: rule?.code ?? null,
      quote: rule?.standardText ?? null,
      quoteVerified: Boolean(rule),
      evidence: f.evidence,
      page: 1,
      region: f.region,
      severity: f.severity,
      confidence: f.kind === "manual_check" ? 0.62 : 0.9,
    });
  }
  run.status = "succeeded";
  run.attempts = 1;
  record(s, "system", "RUN_SUCCEEDED", {
    ...versionRef(s, v),
    runId: run.id,
    packRef,
    detail: { checkType: run.checkType, band: result.band, finalScore: result.finalScore },
  });
}

/** Moves every scoring version forward to the current time. Called before each fake request. */
export function tickScoring(s: MockState): void {
  const now = Date.now();
  for (const v of s.versions.filter((x) => x.status === "scoring")) {
    const runs = latestRuns(s, v.id);
    for (const ct of CHECKS) {
      const run = runs[ct];
      if (!run || (run.status !== "pending" && run.status !== "running")) continue;
      const elapsed = (now - new Date(run.createdAt).getTime()) / 1000;
      const [startAt, settleAt] = TIMING[ct];
      if (elapsed >= settleAt) settleRun(s, v, run);
      else if (elapsed >= startAt) run.status = "running";
    }
    const latest = Object.values(latestRuns(s, v.id));
    if (latest.some((r) => r.status === "pending" || r.status === "running")) continue;

    const asset = assetOf(s, v);
    v.statusChangedAt = nowIso();
    const failed = latest.filter((r) => r.status === "failed");
    if (failed.length) {
      v.status = "scoring_failed";
      v.overallBand = null;
      record(s, "system", "VERSION_SCORING_FAILED", { ...versionRef(s, v), detail: { failedChecks: failed.map((r) => r.checkType) } });
      const summary = [...new Set(failed.map((r) => r.errorCode ?? "error"))].join(", ");
      notify(s, [v.preparedBy, ...membersWithRole(s, asset.campaignId, "admin")], {
        kind: "scoring_failed",
        title: "Scoring failed",
        message: NOTIFICATION_TEXT.scoringFailed(v.displayRef, summary),
        targetUrl: versionUrl(s, v),
        versionId: v.id,
        email: false,
      });
      continue;
    }
    const bands = effectiveBands(s, v.id);
    v.status = "in_review";
    v.overallBand = bands.overall;
    record(s, "system", "VERSION_SCORED", { ...versionRef(s, v), detail: { overallBand: bands.overall } });
    notify(
      s,
      [v.preparedBy, ...membersWithRole(s, asset.campaignId, "checker")],
      {
        kind: "version_scored",
        title: "Version scored and ready for review",
        message: NOTIFICATION_TEXT.scored(v.displayRef, bands.overall ?? "na"),
        targetUrl: versionUrl(s, v, "/review"),
        versionId: v.id,
        email: false,
      },
    );
  }
}

/** Seconds until the next progress poll (2, 4, 8, then 15) given how long the version has been scoring. */
export function nextPollSeconds(sinceIso: string | null): number {
  const elapsed = sinceIso ? (Date.now() - new Date(sinceIso).getTime()) / 1000 : 0;
  if (elapsed < 2) return 2;
  if (elapsed < 6) return 4;
  if (elapsed < 14) return 8;
  return 15;
}

