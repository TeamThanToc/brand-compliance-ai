// Owner: M2 (Ownership.md). The scoring job for one version (Architecture.md §7 steps 2–5, FR-SCORE-02 … 06):
// prepare the file once, run each pending check under a lease, validate, verify quotes, apply gates, store the
// result, and settle the version when every run is settled. The queue consumer in apps/api calls it.
import type { CheckType, RunErrorCode } from "@bcai/contracts";
import { MAX_RUN_ATTEMPTS, UNCLEAR_SCOPE_EVIDENCE, applyGates, applyMeasurements, compareWithRegister, foreignMarks, measurementsKeyOf, resolveRuns, repeatsCompared, repeatsForeignMark, settleModelBreach, verifyQuote, type ComparedFinding, type Extraction, type ScoringRule } from "./domain.js";
import { ensureProviderFile, releaseProviderFile } from "../provider-file.js";
import { LlmError, type LlmProvider, type ProviderFile } from "../provider.js";
import { OUTPUT_SCHEMA_VERSION, checkOutputIssues, parseCheckOutput, type CheckOutput, type Comparison } from "./output.js";
import { PROMPT_VERSION } from "./prompts.js";
import { CHECK_TIMEOUT_MS, buildCheckRequest, scoringSeed } from "./request.js";
import type { NewFinding, NewResult, RunRow, ScoringStore, ScoringVersion } from "./store.js";

export const LEASE_MS = 150_000;

const SETTLED = new Set(["succeeded", "failed", "na"]);
const WHOLE_PAGE = { x: 0, y: 0, width: 1, height: 1 };

const SAFE_ERROR_MESSAGES: Record<RunErrorCode, string> = {
  timeout: "AI service did not answer in time",
  rate_limited: "AI service is busy; retrying",
  quota_reached: "daily AI quota reached",
  blocked: "AI could not assess",
  invalid_output: "AI returned an invalid response",
  upload_failed: "File could not be sent to AI service",
  provider_error: "AI service error",
  file_mismatch: "The stored file does not match the uploaded file",
};

/** Fixed user-safe error messages so raw provider errors never reach the UI (FR-SCORE-08, FR-OPS-02). */
export function safeRunErrorMessage(code: RunErrorCode): string {
  return SAFE_ERROR_MESSAGES[code];
}

export function claimsKeyOf(claims: ScoringVersion["claims"]): string {
  return JSON.stringify(claims.map((c) => [c.text, c.hasSource, c.limits ?? null, c.validUntil ?? null, c.location ?? null]));
}

export interface JobDeps {
  store: ScoringStore;
  provider: LlmProvider;
  now?: () => Date;
  /** Quote similarity threshold (`QUOTE_SIMILARITY`, FR-SCORE-04). */
  quoteThreshold?: number;
  /** Called before each model call; throws a non-transient LlmError to stop it (pacing and cap, FR-SCORE-11). */
  beforeCall?: (run: RunRow) => Promise<void>;
  /** True when today's call cap is already reached; checked before the upload (FR-SCORE-11). */
  quotaReached?: () => Promise<boolean>;
  /** Called after each model call with the provider's token counts. */
  afterCall?: (run: RunRow, outcome: { ok: boolean; inputTokens: number; outputTokens: number; error?: LlmError }) => Promise<void>;
  /** Operational log line. Never the model's text, the caption or a claim. */
  log?: (event: string, fields: Record<string, unknown>) => void;
}

export type RunOutcome =
  | { runId: string; checkType: CheckType; outcome: "succeeded" }
  | { runId: string; checkType: CheckType; outcome: "skipped" }
  | { runId: string; checkType: CheckType; outcome: "reused" }
  | { runId: string; checkType: CheckType; outcome: "retry"; code: RunErrorCode; attempts: number; retryAfterMs: number | null }
  | { runId: string; checkType: CheckType; outcome: "failed"; code: RunErrorCode };

export interface JobResult {
  /** The status the version reached in this job, if it settled. */
  settled: "in_review" | "scoring_failed" | null;
  runs: RunOutcome[];
  /** True when a run went back to `pending`: the consumer retries the message (FR-SCORE-08). */
  retry: boolean;
  /** Largest provider retry hint among the retried runs. */
  retryAfterMs: number | null;
  /** Attempts of the retried run with the most attempts, for the back-off schedule. */
  maxAttempts: number;
}

/** Rules of `pack` scored for this check on this version (the same selection as at Submit). */
function rulesFor(version: ScoringVersion, checkType: CheckType): { rules: ScoringRule[]; scopeNote: string | null; scope: boolean } {
  const plan = resolveRuns({ channel: version.channel, intent: version.intent, claimCount: version.claims.length, rules: version.packRules });
  const run = plan.runs.find((r) => r.checkType === checkType)!;
  return { rules: run.rules, scopeNote: run.scopeNote, scope: plan.scopeManualCheck };
}

function normalizeRegion(region: CheckOutput["findings"][number]["region"], page: number) {
  const label = region.label?.trim();
  return { ...region, label: label && label.length > 0 ? label : `Page ${page}` };
}

/** The lists the model copied for the comparison; null for Check 01, which has none. */
function extractionOf(out: Partial<Comparison>): Extraction | null {
  if (!out.conditions || !out.promises || !out.printed_numbers) return null;
  return {
    printedNumbers: out.printed_numbers,
    conditions: out.conditions.map((c) => ({ source: c.source, sourceQuote: c.source_quote, fact: c.fact, kind: c.kind, artworkQuote: c.artwork_quote, page: c.page, relation: c.relation })),
    promises: out.promises.map((p) => ({ artworkQuote: p.artwork_quote, page: p.page, registerQuote: p.register_quote })),
  };
}

/** Turns the model's answer into stored findings: quotes verified, severity and rule id from the catalogue. */
export function toFindings(version: ScoringVersion, out: CheckOutput & Partial<Comparison>, scope: boolean, quoteThreshold?: number, checkType?: CheckType, compared: readonly ComparedFinding[] = []): NewFinding[] {
  const byCode = new Map(version.packRules.map((r) => [r.code, r]));
  const standard = new Map(version.packRules.map((r) => [r.code, r.standardText]));
  const extraction = extractionOf(out);
  const own = out.findings.filter((f) =>
    checkType === "logo"
      ? !repeatsForeignMark({ ruleCode: f.rule_code, page: f.page, evidence: f.evidence, artworkQuote: f.artwork_quote, region: f.region }, compared)
      : f.kind !== "violation" || !repeatsCompared({ ruleCode: f.rule_code, evidence: f.evidence }, compared));
  const findings: NewFinding[] = own.map((f) => {
    const rule = f.rule_code ? byCode.get(f.rule_code) : undefined;
    return {
      kind: f.kind === "violation" && extraction && checkType
        ? settleModelBreach({ ruleCode: f.rule_code, artworkQuote: f.artwork_quote, evidence: f.evidence, page: f.page }, { checkType, pageCount: version.pageCount, claims: version.claims, extraction }, compared)
        : f.kind,
      ruleId: rule?.id ?? null,
      ruleCode: f.rule_code,
      quote: f.rule_quote,
      // An unknown rule code or an unverified quote is kept, flagged, and can never cause a FAIL (G3).
      quoteVerified: verifyQuote({ quote: f.rule_quote, ruleCode: f.rule_code, packRules: standard, ...(quoteThreshold ? { threshold: quoteThreshold } : {}) }),
      evidence: f.evidence,
      page: f.page,
      region: normalizeRegion(f.region, f.page),
      // The catalogue's severity counts, not the model's; default null to "minor" so FindingSchema stays valid.
      severity: rule?.severity ?? f.severity ?? "minor",
      confidence: f.confidence,
    };
  });
  for (const area of out.unreadable_areas) {
    findings.push({ kind: "unreadable", ruleId: null, ruleCode: null, quote: null, quoteVerified: false, evidence: area.note || "Unreadable area", page: area.page, region: normalizeRegion(area.region, area.page), severity: "minor", confidence: 1 });
  }
  if (out.suspected_injection && !findings.some((f) => f.kind === "suspected_injection")) {
    findings.push({
      kind: "suspected_injection",
      ruleId: null,
      ruleCode: null,
      quote: null,
      quoteVerified: false,
      evidence: "The model reported text in the asset or caption that tries to instruct it.",
      page: 1,
      region: { ...WHOLE_PAGE, label: "Suspected injection" },
      severity: "major",
      confidence: 1,
    });
  }
  if (checkType !== "logo" && version.claims.some((c) => !c.hasSource) && !findings.some((f) => f.kind === "missing_evidence")) {
    findings.push({
      kind: "missing_evidence",
      ruleId: null,
      ruleCode: null,
      quote: null,
      quoteVerified: false,
      evidence: "One or more registered claims have no source reference.",
      page: 1,
      region: { ...WHOLE_PAGE, label: "Claims" },
      severity: "major",
      confidence: 1,
    });
  }
  if (scope) {
    findings.push({ kind: "manual_check", ruleId: null, ruleCode: null, quote: null, quoteVerified: false, evidence: UNCLEAR_SCOPE_EVIDENCE, page: 1, region: { ...WHOLE_PAGE, label: "Scope" }, severity: "major", confidence: 1 });
  }
  return findings;
}

/**
 * What code concludes from what the model copied: the logos it listed against the allowed marks (Check 01, ADR-073),
 * the conditions against the claim register (Checks 02 and 03, ADR-072).
 */
export function comparedFindings(version: ScoringVersion, checkType: CheckType, rules: readonly ScoringRule[], out: Pick<CheckOutput, "detected_marks"> & Partial<Comparison>, allowedMarks: readonly { label: string }[] = []): ComparedFinding[] {
  if (checkType === "logo") {
    return foreignMarks({
      seen: out.detected_marks.map((m) => ({ name: m.name, page: m.page, region: m.region, matched: m.matched_allowed_mark, confidence: m.confidence })),
      allowed: allowedMarks.map((m) => m.label),
      rules,
    });
  }
  const extraction = extractionOf(out);
  return extraction ? compareWithRegister({ checkType, pageCount: version.pageCount, caption: version.caption, claims: version.claims, rules, extraction }) : [];
}

async function runOne(run: RunRow, version: ScoringVersion, file: ProviderFile, deps: JobDeps): Promise<RunOutcome> {
  const { store, provider } = deps;
  const now = deps.now ?? (() => new Date());
  const lease = await store.takeLease(run.id, now(), LEASE_MS);
  if (!lease) return { runId: run.id, checkType: run.checkType, outcome: "skipped" };

  const fail = async (code: RunErrorCode, _message?: string): Promise<RunOutcome> => {
    await store.failRun(run.id, code, safeRunErrorMessage(code), now());
    return { runId: run.id, checkType: run.checkType, outcome: "failed", code };
  };
  const retryOrFail = async (code: RunErrorCode, message: string, retryAfterMs: number | null): Promise<RunOutcome> => {
    if (lease.attempts >= MAX_RUN_ATTEMPTS) return fail(code, message);
    await store.releaseRun(run.id, code);
    return { runId: run.id, checkType: run.checkType, outcome: "retry", code, attempts: lease.attempts, retryAfterMs };
  };
  // Invalid output is retried once: two in a row fail the run (AC-SCORE-04.3). A provider fault in between, which
  // says nothing about the answer, does not count towards that.
  const invalidOutput = async (message: string, issues: string[]): Promise<RunOutcome> => {
    deps.log?.("scoring_output_invalid", { runId: run.id, checkType: run.checkType, attempt: lease.attempts, issues });
    return lease.errorCode === "invalid_output" ? fail("invalid_output", message) : retryOrFail("invalid_output", message, null);
  };

  const { rules, scopeNote, scope } = rulesFor(version, run.checkType);
  const measured = applyMeasurements({ checkType: run.checkType, channel: version.channel, pageCount: version.pageCount, rules, measurements: version.measurements });
  const allowedMarks = run.checkType === "logo" ? await store.allowedMarks(version.id) : [];
  const request = buildCheckRequest({
    checkType: run.checkType,
    asset: { fileUri: file.uri, mimeType: file.mimeType },
    caption: version.caption,
    claims: version.claims,
    // What code measured is not asked again: the model cannot measure, and its guess would only add noise.
    rules: rules.filter((r) => !measured.decided.includes(r.code)).map((r) => ({ code: r.code, ...(r.title ? { title: r.title } : {}), standardText: r.standardText, howToCheck: r.howToCheck ?? null, severity: r.severity, needsManual: r.needsManual })),
    allowedMarks,
    timeoutMs: CHECK_TIMEOUT_MS,
    seed: scoringSeed(run.round, lease.attempts),
  });

  let answer;
  try {
    // Pacing and the daily cap; a refusal here means no call was made.
    await deps.beforeCall?.(lease);
  } catch (e) {
    if (!(e instanceof LlmError)) throw e;
    if (!e.transient) return fail(e.code, e.message);
    return retryOrFail(e.code, e.message, e.retryAfterMs);
  }
  try {
    answer = await provider.generate(request);
    await deps.afterCall?.(lease, { ok: true, inputTokens: answer.usage.inputTokens, outputTokens: answer.usage.outputTokens });
  } catch (e) {
    if (!(e instanceof LlmError)) throw e;
    await deps.afterCall?.(lease, { ok: false, inputTokens: 0, outputTokens: 0, error: e });
    if (!e.transient) return fail(e.code, e.message);
    if (e.code === "invalid_output") return invalidOutput(e.message, ["(root): not_json"]);
    return retryOrFail(e.code, e.message, e.retryAfterMs);
  }

  const out = parseCheckOutput(answer.json, run.checkType);
  if (!out) return invalidOutput("Model answer does not fit the output schema", checkOutputIssues(answer.json, run.checkType));

  // Measured and compared by code first, then what the model reports itself.
  const compared = comparedFindings(version, run.checkType, rules, out, allowedMarks);
  const byCode = [...measured.findings, ...compared];
  const findings = [...byCode, ...toFindings(version, out, scope, deps.quoteThreshold, run.checkType, compared)];
  const breaches = byCode.filter((f) => f.kind === "violation");
  // A model that overlooked the logo it listed would say here that there is none.
  const reasonOfModel = run.checkType === "logo" && compared.length > 0 ? "" : ` The model on the other rules: ${out.reason}`;
  const marksReliedOn = run.checkType === "logo" ? marksReliedOnOf(out.detected_marks, allowedMarks) : [];
  const gates = applyGates({
    checkType: run.checkType,
    modelScore: out.model_score,
    findings,
    uncertainty: out.uncertainty,
    unreadableAreas: out.unreadable_areas.length,
    unnamedMark: out.detected_marks.some((m) => !m.name),
    suspectedInjection: out.suspected_injection,
  });
  const rawRef = await store.saveRaw(run.id, answer.text);
  const result: NewResult = {
    runId: run.id,
    versionId: version.id,
    checkType: run.checkType,
    modelScore: gates.modelScore,
    finalScore: gates.finalScore,
    band: gates.band,
    gatesApplied: gates.gatesApplied,
    reason: breaches.length ? `${breaches.map((f) => `${f.ruleCode}, page ${f.page}: ${f.evidence}`).join(" ")}${reasonOfModel}` : out.reason,
    scopeNote,
    uncertainty: out.uncertainty,
    modelId: answer.modelId,
    promptVersion: PROMPT_VERSION,
    schemaVersion: OUTPUT_SCHEMA_VERSION,
    rawRef,
    reused: false,
    reusedFromResultId: null,
    marksReliedOn,
  };
  await store.completeRun(result, findings, now());
  return { runId: run.id, checkType: run.checkType, outcome: "succeeded" };
}

const normLabel = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The allowed marks Check 01 relied on: those whose label the model returned as `matched_allowed_mark`
 * (case and spacing ignored). A returned label that names no mark given counts every mark given, so release
 * gate 6 errs on the side of blocking (FR-REL-02; bug report item 6). Ids come in the order the marks were given.
 */
export function marksReliedOnOf(
  detected: readonly { matched_allowed_mark: string | null }[],
  given: readonly { id: string; label: string }[],
): string[] {
  const relied = new Set<string>();
  for (const d of detected) {
    const wanted = d.matched_allowed_mark === null ? "" : normLabel(d.matched_allowed_mark);
    if (!wanted) continue;
    const hits = given.filter((m) => normLabel(m.label) === wanted);
    for (const m of hits.length ? hits : given) relied.add(m.id);
  }
  return given.filter((m) => relied.has(m.id)).map((m) => m.id);
}

/** Settles the version when every run of the latest round is settled, then deletes the provider copy. */
export async function settleIfDone(versionId: string, deps: Pick<JobDeps, "store" | "provider" | "now">): Promise<"in_review" | "scoring_failed" | null> {
  const now = deps.now ?? (() => new Date());
  const runs = await deps.store.listRuns(versionId);
  if (runs.length === 0 || !runs.every((r) => SETTLED.has(r.status))) return null;
  const to = runs.some((r) => r.status === "failed") ? "scoring_failed" : "in_review";
  const moved = await deps.store.settleVersion(versionId, to, now());
  await releaseProviderFile({ versionId, versionStatus: to, provider: deps.provider, store: deps.store.providerFiles, now });
  return moved ? to : null;
}

/** Copies an earlier identical result into this run as a new row marked `reused`; null when there is none. */
async function reuseResult(run: RunRow, version: ScoringVersion, deps: JobDeps): Promise<RunOutcome | null> {
  const original = await deps.store.findReusable({
    campaignId: version.campaignId,
    sha256: version.sha256,
    checkType: run.checkType,
    packKey: version.packKey,
    promptVersion: PROMPT_VERSION,
    modelId: deps.provider.modelId,
    channel: version.channel,
    intent: version.intent,
    caption: version.caption,
    claimsKey: claimsKeyOf(version.claims),
    measurementsKey: measurementsKeyOf(version.measurements),
  });
  if (!original) return null;
  const now = deps.now ?? (() => new Date());
  const lease = await deps.store.takeLease(run.id, now(), LEASE_MS);
  if (!lease) return { runId: run.id, checkType: run.checkType, outcome: "skipped" };
  const { id, createdAt: _createdAt, findings, ...fields } = original;
  // The scope note belongs to this version's channel, not to the original's.
  const { scopeNote } = rulesFor(version, run.checkType);
  await deps.store.completeRun({ ...fields, runId: run.id, versionId: version.id, scopeNote, reused: true, reusedFromResultId: id }, findings, now());
  return { runId: run.id, checkType: run.checkType, outcome: "reused" };
}

export async function runScoringJob(versionId: string, deps: JobDeps): Promise<JobResult> {
  const { store, provider } = deps;
  const now = deps.now ?? (() => new Date());
  const empty: JobResult = { settled: null, runs: [], retry: false, retryAfterMs: null, maxAttempts: 0 };

  const version = await store.getVersion(versionId);
  if (!version) return empty;
  if (version.status !== "scoring") {
    // A late or duplicate message: make sure the provider copy is gone, nothing else.
    await releaseProviderFile({ versionId, versionStatus: version.status, provider, store: store.providerFiles, now });
    return empty;
  }

  const t = now().getTime();
  const candidates = (await store.listRuns(versionId)).filter((r) => r.status === "pending" || (r.status === "running" && (r.leaseUntil?.getTime() ?? 0) < t));
  const outcomes: RunOutcome[] = [];

  // Identical file, check, pack, prompt and model: copy the earlier result, no provider call (FR-SCORE-12).
  const due: RunRow[] = [];
  for (const r of candidates) {
    const reused = await reuseResult(r, version, deps);
    if (reused) outcomes.push(reused);
    else due.push(r);
  }

  if (due.length > 0 && (await deps.quotaReached?.())) {
    // Daily cap reached: fail now, without touching the provider at all (FR-SCORE-11).
    for (const r of due) {
      await store.failRun(r.id, "quota_reached", "daily AI quota reached", now());
      outcomes.push({ runId: r.id, checkType: r.checkType, outcome: "failed", code: "quota_reached" });
    }
    return { ...empty, runs: outcomes, settled: await settleIfDone(versionId, deps) };
  }

  if (due.length > 0) {
    let file: ProviderFile;
    try {
      file = await ensureProviderFile({ versionId, provider, store: store.providerFiles, openObject: () => store.openObject(versionId), now });
    } catch (e) {
      // Upload failures are transient and retried before any check runs (FR-SCORE-02).
      if (e instanceof LlmError && e.transient) return { ...empty, retry: true, retryAfterMs: e.retryAfterMs };
      if (e instanceof LlmError) {
        // A stored file that does not match its recorded hash fails every check for good (ADR-068).
        const code = e.code === "file_mismatch" ? "file_mismatch" : "upload_failed";
        for (const r of due) {
          await store.failRun(r.id, code, e.message, now());
          outcomes.push({ runId: r.id, checkType: r.checkType, outcome: "failed", code });
        }
        return { ...empty, runs: outcomes, settled: await settleIfDone(versionId, deps) };
      }
      throw e;
    }
    // The three checks run in parallel; pacing is applied in beforeCall (FR-SCORE-11).
    outcomes.push(...(await Promise.all(due.map((r) => runOne(r, version, file, deps)))));
  }

  const retried = outcomes.filter((o): o is Extract<RunOutcome, { outcome: "retry" }> => o.outcome === "retry");
  const hints = retried.map((o) => o.retryAfterMs).filter((h): h is number => h !== null);
  return {
    settled: await settleIfDone(versionId, deps),
    runs: outcomes,
    retry: retried.length > 0,
    retryAfterMs: hints.length ? Math.max(...hints) : null,
    maxAttempts: Math.max(0, ...retried.map((o) => o.attempts)),
  };
}
