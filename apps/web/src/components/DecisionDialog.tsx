// Owner: Leader (Ownership.md). DecisionDialog (UX-UI.md §6.2.5) for Approve, Override, Reject (Checker or
// Admin), Escalate, Resolve escalation and Confirm N/A on SCR-13, SCR-14 and SCR-15. It validates the
// form; the page sends { versionId, expectedStatus, idempotencyKey } with the payload (FR-REVIEW-08).
import type { Band, CheckType, DecisionKind } from "@bcai/contracts";
import { UPLOAD_LIMITS } from "@bcai/contracts";
import { useState } from "react";
import { toApiError } from "../data/errors";
import { BAND_LABEL, CHECK_LABEL, CHECK_NO, CONFIRM } from "../lib/copy";
import { sniffMime } from "../lib/pdf";
import { overrideTargets } from "../lib/review-rules";
import { ErrorBanner, Modal } from "./feedback";
import { Button, Field, Input, Select, Textarea } from "./ui";

export interface DecisionPayload {
  comment?: string;
  toBand?: "pass" | "review";
  evidenceFileName?: string;
}

const TITLE: Record<DecisionKind, string> = {
  approve: "Approve version",
  reject: "Reject version",
  override: "Override check",
  escalate: "Escalate to Admin",
  resolve_escalation: "Resolve escalation",
  confirm_na: "Confirm N/A",
};

const MIN_COMMENT: Partial<Record<DecisionKind, number>> = { reject: 10, override: 20, escalate: 1, resolve_escalation: 1 };

export function DecisionDialog({
  open,
  mode,
  displayRef,
  targetCheck,
  fromBand,
  adminReject,
  manualCount,
  isSubmitting,
  error,
  onSubmit,
  onClose,
  onReload,
}: {
  open: boolean;
  mode: DecisionKind;
  displayRef: string;
  targetCheck?: CheckType;
  fromBand?: Band | null;
  adminReject?: boolean;
  /** Manual checks the approval will record as ticked. */
  manualCount?: number;
  isSubmitting: boolean;
  error: unknown;
  onSubmit: (payload: DecisionPayload) => void;
  onClose: () => void;
  onReload?: () => void;
}) {
  const targets = overrideTargets(fromBand ?? null);
  const [comment, setComment] = useState("");
  const [toBand, setToBand] = useState<"pass" | "review" | "">(targets.length === 1 ? targets[0]! : "");
  const [evidence, setEvidence] = useState<string>("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const min = MIN_COMMENT[mode] ?? 0;
  const text = comment.trim();
  const commentError = touched && text.length < min ? (min <= 1 ? "Write a comment." : `Write at least ${min} characters (${text.length}/${min}).`) : null;
  const evidenceError = touched && mode === "override" && !evidence ? "Attach one evidence file." : fileError;
  const bandError = touched && mode === "override" && !toBand ? "Choose the band to move to." : null;
  const stale = error ? toApiError(error).code === "STALE_VERSION" : false;

  const body = {
    approve: CONFIRM.approve(displayRef),
    reject: adminReject ? CONFIRM.adminReject(displayRef) : CONFIRM.checkerReject(displayRef),
    override: `Move Check ${targetCheck ? `${CHECK_NO[targetCheck]} ${CHECK_LABEL[targetCheck]}` : ""} from ${fromBand ? BAND_LABEL[fromBand] : "—"} to a better band. The AI score stays visible beside the overridden band.`,
    escalate: `Ask a campaign Admin for guidance on ${displayRef}. Approve stays blocked until an Admin resolves it; Reject stays possible.`,
    resolve_escalation: `Answer the escalation on ${displayRef}. The escalating Checker is told and Approve is no longer blocked by it.`,
    confirm_na: `Confirm that Check ${targetCheck ? `${CHECK_NO[targetCheck]} ${CHECK_LABEL[targetCheck]}` : ""} does not apply to ${displayRef}.`,
  }[mode];

  const pickEvidence = async (file: File | undefined) => {
    setFileError(null);
    setEvidence("");
    if (!file) return;
    if (file.size > UPLOAD_LIMITS.evidenceBytes) return setFileError("The evidence file must be 10 MB or smaller.");
    if (!(await sniffMime(file))) return setFileError("Use a PDF, PNG or JPG evidence file.");
    setEvidence(file.name);
  };

  const submit = () => {
    setTouched(true);
    if (text.length < min) return;
    if (mode === "override" && (!toBand || !evidence)) return;
    onSubmit({ comment: text || undefined, toBand: toBand || undefined, evidenceFileName: evidence || undefined });
  };

  const destructive = mode === "reject";
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && !isSubmitting && onClose()}
      title={adminReject ? "Reject approved version" : TITLE[mode]}
      description={body}
      width={540}
      footer={
        <>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button variant={destructive ? "destructive" : "primary"} loading={isSubmitting} onClick={submit}>
            {adminReject ? "Reject approved version" : TITLE[mode]}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error ? <ErrorBanner error={error} onReload={stale ? onReload : undefined} /> : null}
        {mode === "approve" && manualCount ? <p className="text-sm text-ink-2">{manualCount} ticked manual checks are recorded with the approval.</p> : null}
        {mode === "override" && (
          <Field label="Move to band" htmlFor="dd-band" required error={bandError}>
            <Select id="dd-band" value={toBand} onChange={(e) => setToBand(e.target.value as "pass" | "review" | "")}>
              <option value="">Choose…</option>
              {targets.map((b) => (
                <option key={b} value={b}>
                  {BAND_LABEL[b]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label={mode === "override" ? "Reason" : mode === "approve" || mode === "confirm_na" ? "Comment (optional)" : "Comment"}
          htmlFor="dd-comment"
          required={min > 0}
          hint={min > 1 ? `At least ${min} characters.` : undefined}
          error={commentError}
        >
          <Textarea id="dd-comment" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} aria-invalid={Boolean(commentError) || undefined} autoFocus />
        </Field>
        {mode === "override" && (
          <Field label="Evidence file" htmlFor="dd-evidence" required hint={evidence ? `Attached: ${evidence}` : "PDF, PNG or JPG, at most 10 MB."} error={evidenceError}>
            <Input id="dd-evidence" type="file" accept="application/pdf,image/png,image/jpeg" className="py-1.5" onChange={(e) => void pickEvidence(e.target.files?.[0])} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
