// Owner: Leader (Ownership.md). Record views (UX-UI.md §6.2.5): ReleaseGateChecklist, HistoryTimeline,
// CopyableLinkField, ShortcutHelpDialog and DecisionList.
import type { AuditEvent, Decision, EmailStatus, ReleaseGateStatus } from "@bcai/contracts";
import { Check, CircleCheck, CircleX, Copy, Mail, Printer, TriangleExclamationPoint } from "lucide-react";
import { useState } from "react";
import { CHECK_NO, DECISION_LABEL, EMAIL_STATUS_LABEL, OUTCOME_LABEL, ROLE_LABEL } from "../lib/copy";
import { sgtDateTime, shortHash } from "../lib/format";
import { Pill } from "./badges";
import { StoredFileLink, evidencePath } from "./StoredFileLink";
import { Modal } from "./feedback";
import { Button, Kbd, cx } from "./ui";

// ------------------------------------------------------------------ ReleaseGateChecklist (FR-REL-02, 03)

export function ReleaseGateChecklist({ gates, compact }: { gates: ReleaseGateStatus[]; compact?: boolean }) {
  if (compact)
    return (
      <ol className="flex flex-wrap gap-1" aria-label="Release gates">
        {gates.map((g) => (
          <li key={g.gate} title={g.passed ? `Gate ${g.gate} ${g.name}: Pass` : `Gate ${g.gate} ${g.name}: ${g.failureMessage}`}>
            <span
              className={cx(
                "inline-flex items-center gap-0.5 rounded-sm border px-1 py-0.5 text-xs font-semibold tabular",
                g.passed ? "border-pass-border bg-pass-bg text-pass-text" : "border-fail-border bg-fail-bg text-fail-text",
              )}
            >
              {g.passed ? <Check className="size-3" aria-hidden /> : <CircleX className="size-3" aria-hidden />}
              {g.gate}
              <span className="sr-only">
                {g.name} {g.passed ? "Pass" : "Blocked"}
              </span>
            </span>
          </li>
        ))}
      </ol>
    );
  return (
    <ol className="flex flex-col divide-y divide-matte rounded-lg border border-line bg-surface">
      {gates.map((g) => (
        <li key={g.gate} className="flex items-start gap-3 px-4 py-2.5">
          {g.passed ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-pass-border" aria-hidden /> : <CircleX className="mt-0.5 size-5 shrink-0 text-fail-border" aria-hidden />}
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              Gate {g.gate} · {g.name} <span className={g.passed ? "text-pass-text" : "text-fail-text"}>— {g.passed ? "Pass" : "Blocked"}</span>
            </p>
            {!g.passed && g.failureMessage && <p className="text-sm text-fail-text">{g.failureMessage}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ------------------------------------------------------------------ HistoryTimeline (FR-HIST-02)

const humanAction = (a: string) => a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, " ");

function detailText(e: AuditEvent): string[] {
  const d = e.detail as Record<string, unknown>;
  const out: string[] = [];
  if (typeof d.displayId === "string") out.push(d.displayId);
  if (typeof d.checkType === "string") out.push(`check ${d.checkType}`);
  if (typeof d.band === "string") out.push(`band ${d.band.toUpperCase()}`);
  if (typeof d.finalScore === "number") out.push(`score ${d.finalScore}`);
  if (typeof d.overallBand === "string") out.push(`overall ${d.overallBand.toUpperCase()}`);
  if (typeof d.fromBand === "string" && typeof d.toBand === "string") out.push(`${d.fromBand.toUpperCase()} → ${d.toBand.toUpperCase()}`);
  const gates = (d.failingGates ?? d.failedGates) as number[] | undefined;
  if (Array.isArray(gates)) out.push(`gates ${gates.join(", ")}`);
  if (Array.isArray(d.fields)) out.push(`fields: ${(d.fields as string[]).join(", ")}`);
  if (typeof d.errorCode === "string") out.push(d.errorCode);
  return out;
}

export function HistoryTimeline({ events, printable, onPrint, empty = "No history events yet." }: { events: AuditEvent[]; printable?: boolean; onPrint?: () => void; empty?: string }) {
  if (!events.length) return <p className="text-muted">{empty}</p>;
  return (
    <div>
      {printable && onPrint && (
        <div className="mb-3 flex justify-end no-print">
          <Button size="sm" icon={<Printer className="size-4" aria-hidden />} onClick={onPrint}>
            Print audit summary
          </Button>
        </div>
      )}
      <ol className="relative flex flex-col gap-0 border-l-2 border-matte pl-5">
        {events.map((e) => (
          <li key={e.eventId} className="relative pb-4 last:pb-0">
            <span
              className={cx(
                "absolute top-1.5 -left-[27px] size-3 rounded-full border-2 bg-surface",
                e.outcome === "ok" ? "border-brand" : e.outcome === "denied" ? "border-esc-border" : "border-fail-border",
              )}
              aria-hidden
            />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <time dateTime={e.at} className="font-mono text-xs text-muted tabular">
                {e.atSgt || sgtDateTime(e.at)}
              </time>
              <span className="font-medium">{humanAction(e.action)}</span>
              {e.outcome !== "ok" && <Pill tone={e.outcome === "denied" ? "esc" : "fail"} icon={TriangleExclamationPoint} label={OUTCOME_LABEL[e.outcome]} />}
              {e.displayRef && <span className="font-mono text-xs text-ink-2">{e.displayRef}</span>}
            </div>
            <p className="mt-0.5 text-sm text-ink-2">
              {e.actorName}
              {e.actorRoles.length > 0 && <span className="text-muted"> ({e.actorRoles.map((r) => ROLE_LABEL[r]).join(", ")})</span>}
              {detailText(e).length > 0 && <span className="text-muted"> · {detailText(e).join(" · ")}</span>}
            </p>
            {e.reason && <p className="mt-0.5 text-sm text-plain">{e.reason}</p>}
            <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-faint">
              {e.packRef && <span className="font-mono">{e.packRef}</span>}
              {e.fileSha256 && (
                <span className="font-mono" title={e.fileSha256}>
                  sha256 {shortHash(e.fileSha256)}
                </span>
              )}
              <span className="font-mono">{e.requestId}</span>
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ------------------------------------------------------------------ CopyableLinkField (ADR-042, P-04)

export function CopyableLinkField({ label, url, expiresAt, emailStatus, onCopy }: { label: string; url: string; expiresAt: string; emailStatus: EmailStatus; onCopy?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard blocked: the field stays selectable.
    }
    setCopied(true);
    onCopy?.();
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-ink-2" htmlFor="copy-link">
        {label}
      </label>
      <div className="flex gap-2">
        <input id="copy-link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="h-9 min-w-0 flex-1 rounded-md border border-control bg-subtle px-3 font-mono text-xs" />
        <Button variant="primary" icon={copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>Expires {sgtDateTime(expiresAt, false)}</span>
        <span className={cx("inline-flex items-center gap-1", emailStatus === "failed" && "font-semibold text-fail-text")}>
          <Mail className="size-3.5" aria-hidden /> {EMAIL_STATUS_LABEL[emailStatus]}
          {emailStatus === "failed" && " — share the link yourself; it is still valid."}
        </span>
      </p>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? "Link copied to clipboard" : ""}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ ShortcutHelpDialog (FR-REVIEW-10, WCAG 2.1.4)

export interface ShortcutDefinition {
  keys: string[];
  description: string;
}

export function ShortcutHelpDialog({
  open,
  shortcuts,
  shortcutsEnabled,
  onToggleShortcuts,
  onClose,
}: {
  open: boolean;
  shortcuts: ShortcutDefinition[];
  shortcutsEnabled: boolean;
  onToggleShortcuts: (enabled: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title="Keyboard shortcuts" description="Shortcuts work when the focus is not in a text field. They never approve, reject or release." width={460}>
      <label className="mb-4 flex items-center justify-between gap-3 rounded-md border border-line bg-subtle px-3 py-2">
        <span className="text-sm font-medium">Single-key shortcuts</span>
        <input type="checkbox" role="switch" className="size-4 accent-brand" checked={shortcutsEnabled} onChange={(e) => onToggleShortcuts(e.target.checked)} aria-label="Turn single-key shortcuts on or off" />
      </label>
      <dl className="flex flex-col gap-2">
        {shortcuts.map((s) => (
          <div key={s.description} className="flex items-center justify-between gap-3">
            <dt className="text-sm">{s.description}</dt>
            <dd className="flex gap-1">
              {s.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

// ------------------------------------------------------------------ DecisionList (FR-REVIEW-02 … 07)

/** Decisions on a version, newest first; comments are plain text (T10). */
export function DecisionList({ decisions, nameOf }: { decisions: Decision[]; nameOf?: (userId: string) => string | undefined }) {
  if (!decisions.length) return <p className="text-muted">No decisions yet.</p>;
  const sorted = [...decisions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <ol className="flex flex-col divide-y divide-matte">
      {sorted.map((d) => (
        <li key={d.id} className="py-2.5 first:pt-0 last:pb-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="font-mono text-xs font-semibold">{d.displayId}</span>
            <span className="font-medium">{DECISION_LABEL[d.kind]}</span>
            {d.checkType && <span className="text-muted">Check {CHECK_NO[d.checkType]}</span>}
            {d.fromBand && d.toBand && (
              <span className="text-muted">
                {d.fromBand.toUpperCase()} → {d.toBand.toUpperCase()}
              </span>
            )}
            <span className="text-muted">
              by {nameOf?.(d.actorId) ?? "a reviewer"} ({ROLE_LABEL[d.actorRole]})
            </span>
            <time dateTime={d.createdAt} className="ml-auto font-mono text-xs text-muted tabular">
              {sgtDateTime(d.createdAt, false)}
            </time>
          </p>
          {d.comment && <p className="mt-1 text-sm text-plain">{d.comment}</p>}
          {d.evidenceFileName && (
            <p className="mt-0.5 text-xs text-muted">
              Evidence: <StoredFileLink href={evidencePath(d.id)} name={d.evidenceFileName} />
            </p>
          )}
          {d.tickedManualFindingIds.length > 0 && <p className="mt-0.5 text-xs text-muted">{d.tickedManualFindingIds.length} manual checks ticked</p>}
        </li>
      ))}
    </ol>
  );
}
