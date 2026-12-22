// Owner: Leader (Ownership.md). Result and review building blocks (UX-UI.md §6.2.5): ScoreDisplay,
// FindingCard, ScoringProgressPanel, ManualCheckChecklist, ApprovalReadinessBar, CheckResultPanel.
// Model text, quotes and evidence are rendered as text nodes only (Cybersecurity T10).
import { StoredFileLink, evidencePath } from "./StoredFileLink";
import type { Band, CheckResult, CheckRun, CheckType, Decision, Finding, ScoreGate, VersionStatus } from "@bcai/contracts";
import { BadgeCheck, CircleExclamationPoint, CircleCheck, ClipboardCheck, Clock, LoaderCircle, MapPin, RotateCcw, ShieldQuestionMark } from "lucide-react";
import type { ReactNode } from "react";
import { CHECK_LABEL, CHECK_NO, CHECK_ORDER, FINDING_KIND_LABEL, GATE_EXPLANATION, RUN_ERROR_MESSAGES, SEVERITY_LABEL } from "../lib/copy";
import type { Blocker } from "../lib/review-rules";
import { BandBadge, EscalatedChip, InjectionChip, ManualCheckChip, Pill, ReusedChip, RunStatusBadge } from "./badges";
import { Button, cx } from "./ui";

// ------------------------------------------------------------------ ScoreDisplay (FR-SCORE-06)

export function ScoreDisplay({
  modelScore,
  finalScore,
  band,
  gatesApplied,
  reused,
  scopeNote,
}: {
  modelScore: number | null;
  finalScore: number | null;
  band: Band;
  gatesApplied: ScoreGate[];
  reused: boolean;
  scopeNote?: string | null;
}) {
  const adjusted = modelScore !== null && finalScore !== null && modelScore !== finalScore;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-[28px] leading-8 font-semibold tabular">{finalScore ?? "—"}</span>
        <span className="text-xs text-muted">final score</span>
        {adjusted && (
          <span className="text-sm text-muted tabular">
            model <span className="font-semibold text-ink-2">{modelScore}</span>
          </span>
        )}
        <BandBadge band={band} />
        {reused && <ReusedChip />}
      </div>
      {adjusted && gatesApplied.length > 0 && (
        <p className="text-sm text-ink-2">
          Model scored {modelScore}; {finalScore! < modelScore! ? "lowered" : "raised"} to {finalScore} by{" "}
          {gatesApplied.map((g, i) => (
            <span key={g}>
              {i > 0 && ", "}
              <span className="font-mono text-xs font-semibold">{g}</span> {GATE_EXPLANATION[g]}
            </span>
          ))}
          .
        </p>
      )}
      {scopeNote && <p className="text-xs text-muted italic">{scopeNote}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ FindingCard

export function FindingCard({
  finding,
  ruleCode,
  ruleTitle,
  isSelected,
  onSelect,
  id,
}: {
  finding: Finding;
  ruleCode: string;
  ruleTitle: string;
  isSelected: boolean;
  onSelect: (findingId: string) => void;
  id?: string;
}) {
  const tone =
    finding.kind === "manual_check" ? "border-review-border" : finding.kind === "suspected_injection" ? "border-esc-border" : finding.severity === "blocking" ? "border-fail-border" : "border-line";
  return (
    <button
      id={id}
      type="button"
      aria-pressed={isSelected}
      aria-current={isSelected || undefined}
      onClick={() => onSelect(finding.id)}
      className={cx(
        "w-full rounded-lg border-l-4 border bg-surface p-3 text-left transition-colors duration-[120ms]",
        tone,
        isSelected ? "ring-2 ring-info-border" : "hover:bg-canvas",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-xs font-semibold text-ink">{ruleCode}</span>
        <span className="text-sm text-ink-2">{ruleTitle}</span>
        <span className="ml-auto flex flex-wrap gap-1">
          {finding.kind === "manual_check" && <ManualCheckChip />}
          {finding.kind === "suspected_injection" && <InjectionChip />}
          {finding.kind !== "manual_check" && finding.kind !== "suspected_injection" && (
            <Pill tone={finding.severity === "blocking" ? "fail" : finding.severity === "major" ? "review" : "na"} icon={CircleExclamationPoint} label={`${FINDING_KIND_LABEL[finding.kind]} · ${SEVERITY_LABEL[finding.severity]}`} />
          )}
        </span>
      </div>
      {finding.quote && (
        <blockquote className="mt-2 border-l-2 border-matte pl-2 text-sm text-ink-2 text-plain">
          “{finding.quote}”
          <span className="mt-1 flex items-center gap-1 text-xs">
            {finding.quoteVerified ? (
              <span className="inline-flex items-center gap-1 text-pass-text">
                <BadgeCheck className="size-3.5" aria-hidden /> Quote verified against the rule text
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-review-text">
                <ShieldQuestionMark className="size-3.5" aria-hidden /> Quote not verified — treat with care
              </span>
            )}
          </span>
        </blockquote>
      )}
      <p className="mt-2 text-sm text-ink text-plain">{finding.evidence}</p>
      <p className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted">
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3.5" aria-hidden />
          {finding.region.label}
        </span>
        <span className="tabular">Confidence {Math.round(finding.confidence * 100)}%</span>
      </p>
    </button>
  );
}

// ------------------------------------------------------------------ ScoringProgressPanel (FR-SCORE-13)

export function ScoringProgressPanel({
  runs,
  versionStatus,
  nextRefreshSeconds,
  canRetry,
  retryReason,
  onRetry,
  retrying,
}: {
  runs: CheckRun[];
  versionStatus: VersionStatus;
  nextRefreshSeconds: number | null;
  canRetry: boolean;
  retryReason?: string | null;
  onRetry: () => void;
  retrying?: boolean;
}) {
  const byCheck = new Map(runs.map((r) => [r.checkType, r]));
  const settled = runs.filter((r) => r.status !== "pending" && r.status !== "running").length;
  return (
    <section aria-labelledby="scoring-progress" className="rounded-lg border border-info-border bg-info-bg/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="scoring-progress" className="text-h3 flex items-center gap-2">
          {versionStatus === "scoring" ? <LoaderCircle className="size-4 animate-spin text-info-text" aria-hidden /> : <Clock className="size-4" aria-hidden />}
          {versionStatus === "scoring" ? "AI scoring in progress" : versionStatus === "scoring_failed" ? "Scoring failed" : "Scoring finished"}
        </h2>
        <span className="text-xs text-muted tabular" aria-live="polite">
          {settled}/3 checks settled
          {versionStatus === "scoring" && nextRefreshSeconds ? ` · next refresh in ${nextRefreshSeconds} s` : ""}
        </span>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
        {CHECK_ORDER.map((ct) => {
          const r = byCheck.get(ct);
          return (
            <li key={ct} className={cx("rounded-md border border-line bg-surface p-3 transition-opacity duration-200", r?.status === "running" && "animate-pulse-slow")}>
              <p className="text-xs font-semibold text-muted">
                Check {CHECK_NO[ct]} · {CHECK_LABEL[ct]}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {r ? <RunStatusBadge status={r.status} /> : <span className="text-xs text-faint">Not started</span>}
                {r && r.round > 1 && <span className="text-xs text-muted">round {r.round}</span>}
                {r && <span className="font-mono text-xs text-faint">{r.displayId}</span>}
              </div>
              {r?.status === "failed" && r.errorCode && <p className="mt-1.5 text-xs text-fail-text">{RUN_ERROR_MESSAGES[r.errorCode]}</p>}
              {r?.status === "na" && r.naReason && <p className="mt-1.5 text-xs text-muted">{r.naReason}</p>}
            </li>
          );
        })}
      </ol>
      {versionStatus === "scoring_failed" && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={<RotateCcw className="size-4" aria-hidden />} onClick={onRetry} disabled={!canRetry} loading={retrying}>
            Retry failed checks
          </Button>
          {!canRetry && retryReason && <span className="text-xs text-muted">{retryReason}</span>}
          {canRetry && <span className="text-xs text-muted">Only the failed checks run again; finished checks keep their results.</span>}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ ManualCheckChecklist (ADR-040)

export interface ManualCheckItem {
  findingId: string;
  ruleCode: string;
  checkType: CheckType;
  text: string;
}

export function ManualCheckChecklist({
  items,
  checkedIds,
  disabled,
  disabledReason,
  onToggle,
}: {
  items: ManualCheckItem[];
  checkedIds: string[];
  disabled: boolean;
  disabledReason?: string;
  onToggle: (findingId: string, checked: boolean) => void;
}) {
  if (!items.length) return null;
  const missing = items.filter((i) => !checkedIds.includes(i.findingId)).length;
  return (
    <fieldset id="manual-checks" className="rounded-lg border border-review-border bg-review-bg/50 p-4" disabled={disabled}>
      <legend className="flex items-center gap-2 px-1 text-h3 text-review-text">
        <ClipboardCheck className="size-4" aria-hidden /> Manual checks before approving
      </legend>
      <p className="mb-2 text-sm text-ink-2">
        Measure each item on the final artwork, then tick it. {missing > 0 ? `${missing} left.` : "All checked."}
      </p>
      <ul className="flex flex-col gap-2">
        {items.map((i) => (
          <li key={i.findingId}>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                id={`manual-${i.findingId}`}
                className="mt-0.5 size-4 accent-brand"
                checked={checkedIds.includes(i.findingId)}
                onChange={(e) => onToggle(i.findingId, e.target.checked)}
              />
              <span>
                <span className="font-mono text-xs font-semibold">{i.ruleCode}</span> <span className="text-muted">(Check {CHECK_NO[i.checkType]})</span>{" "}
                <span className="text-plain">{i.text}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {disabled && disabledReason && <p className="mt-2 text-xs text-muted">{disabledReason}</p>}
    </fieldset>
  );
}

// ------------------------------------------------------------------ ApprovalReadinessBar (ADR-051)

export function ApprovalReadinessBar({
  blockers,
  canApprove,
  onJumpToBlocker,
  actions,
  reason,
}: {
  blockers: Blocker[];
  canApprove: boolean;
  onJumpToBlocker: (b: Blocker) => void;
  actions?: ReactNode;
  /** Why Approve is off when no blocker explains it (for example separation of duties). */
  reason?: string | null;
}) {
  return (
    <div className={cx("flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 shadow-sm", canApprove ? "border-pass-border bg-pass-bg" : "border-review-border bg-review-bg")}>
      <div aria-live="polite" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {canApprove ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-pass-text">
            <CircleCheck className="size-4" aria-hidden /> Ready to approve
          </span>
        ) : blockers.length === 0 ? (
          <span className="text-sm font-semibold text-review-text">{reason ?? "Approve is not available"}</span>
        ) : (
          <>
            <span className="text-sm font-semibold text-review-text">
              {blockers.length} {blockers.length === 1 ? "blocker" : "blockers"} before Approve:
            </span>
            {blockers.map((b, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onJumpToBlocker(b)}
                className="rounded-full border border-review-border bg-surface px-2 py-0.5 text-xs font-medium text-review-text hover:bg-review-bg"
                title={b.message}
              >
                {b.kind === "fail" ? `Check ${CHECK_NO[b.checkType]} FAIL` : b.kind === "na" ? `Confirm N/A ${CHECK_NO[b.checkType]}` : b.kind === "manual" ? "Manual check" : "Escalated"}
              </button>
            ))}
            {blockers.some((b) => b.kind === "escalated") && <EscalatedChip />}
          </>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ CheckResultPanel

export function CheckResultPanel({
  checkType,
  run,
  result,
  effectiveBand,
  override,
  naConfirmed,
  children,
  actions,
}: {
  checkType: CheckType;
  run: CheckRun | undefined;
  result: CheckResult | undefined;
  effectiveBand: Band | null;
  override?: Decision;
  naConfirmed?: boolean;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section id={`check-${checkType}`} aria-labelledby={`check-${checkType}-title`} className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-matte px-4 py-3">
        <h3 id={`check-${checkType}-title`} className="text-h3">
          <span className="mr-1 text-accent tabular">{CHECK_NO[checkType]}</span> {CHECK_LABEL[checkType]}
        </h3>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {run && run.status !== "succeeded" && <RunStatusBadge status={run.status} />}
          {effectiveBand && <BandBadge band={effectiveBand} isOverride={Boolean(override)} size="md" />}
          {run?.status === "na" && naConfirmed && <Pill tone="pass" icon={CircleCheck} label="N/A confirmed" />}
        </span>
      </header>
      <div className="flex flex-col gap-3 p-4">
        {run?.status === "na" && <p className="text-sm text-ink-2">Not applicable: {run.naReason}</p>}
        {run?.status === "failed" && run.errorCode && <p className="text-sm text-fail-text">{RUN_ERROR_MESSAGES[run.errorCode]}</p>}
        {(run?.status === "pending" || run?.status === "running") && <p className="text-sm text-muted">This check is still running.</p>}
        {result && (
          <>
            <ScoreDisplay
              modelScore={result.modelScore}
              finalScore={result.finalScore}
              band={result.band}
              gatesApplied={result.gatesApplied}
              reused={result.reused}
              scopeNote={result.scopeNote}
            />
            <p className="text-body text-plain">{result.reason}</p>
            <p className="text-xs text-muted">
              Uncertainty {result.uncertainty} · <span className="font-mono">{result.modelId}</span> · prompt {result.promptVersion}
            </p>
          </>
        )}
        {override && (
          <div className="rounded-md border border-info-border bg-info-bg p-3 text-sm text-info-text">
            <p className="font-semibold">
              Overridden {override.fromBand?.toUpperCase()} → {override.toBand?.toUpperCase()} ({override.displayId})
            </p>
            <p className="mt-1 text-plain">{override.comment}</p>
            {override.evidenceFileName && (
              <p className="mt-1 text-xs">
                Evidence: <StoredFileLink href={evidencePath(override.id)} name={override.evidenceFileName} />
              </p>
            )}
          </div>
        )}
        {children}
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </section>
  );
}
