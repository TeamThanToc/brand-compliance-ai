import { UPLOAD_LIMITS, type Band, type CheckType } from "@bcai/contracts";
import { useRef, useState } from "react";
import type { DecisionPayload } from "../../components/DecisionDialog";
import { ErrorBanner, Modal } from "../../components/feedback";
import { Button, Field, Input, Select, Textarea } from "../../components/ui";
import { toApiError } from "../../data/errors";
import { BAND_LABEL, CHECK_LABEL, CHECK_NO } from "../../lib/copy";
import { sniffMime } from "../../lib/pdf";
import { overrideTargets } from "../../lib/review-rules";

export type ReviewDecisionPayload = DecisionPayload & { evidenceFile?: File };

export function OverrideDialog({
  checkType,
  fromBand,
  submitting,
  error,
  onSubmit,
  onClose,
  onReload,
}: {
  checkType: CheckType;
  fromBand: Band | null;
  submitting: boolean;
  error: unknown;
  onSubmit(payload: ReviewDecisionPayload): void;
  onClose(): void;
  onReload(): void;
}) {
  const choices = overrideTargets(fromBand);
  const [toBand, setToBand] = useState<"pass" | "review" | "">(choices.length === 1 ? choices[0]! : "");
  const [comment, setComment] = useState("");
  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState<string>();
  const [touched, setTouched] = useState(false);
  const selection = useRef(0);
  const text = comment.trim();
  const shortReason = touched && text.length < 20;
  const missingBand = touched && !toBand;
  const evidenceError = fileError ?? (touched && !file ? "Attach one evidence file." : undefined);
  const stale = Boolean(error && toApiError(error).code === "STALE_VERSION");

  async function chooseFile(candidate: File | undefined) {
    const current = ++selection.current;
    setFile(undefined);
    setFileError(undefined);
    if (!candidate) return;
    if (candidate.size > UPLOAD_LIMITS.evidenceBytes) {
      setFileError("The evidence file must be 10 MB or smaller.");
      return;
    }
    const mime = await sniffMime(candidate).catch(() => null);
    if (current !== selection.current) return;
    if (mime) setFile(candidate);
    else setFileError("Use a PDF, PNG or JPG evidence file.");
  }

  function handleSubmit() {
    setTouched(true);
    if (!toBand || text.length < 20 || !file) return;
    onSubmit({ comment: text, toBand, evidenceFileName: file.name, evidenceFile: file });
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && !submitting && onClose()}
      title="Override check"
      description={`Move Check ${CHECK_NO[checkType]} ${CHECK_LABEL[checkType]} to a higher band. The original AI result stays visible.`}
      width={540}
      footer={(
        <>
          <Button onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button variant="primary" loading={submitting} onClick={handleSubmit}>Override check</Button>
        </>
      )}
    >
      <div className="flex flex-col gap-3">
        {Boolean(error) && <ErrorBanner error={error} onReload={stale ? onReload : undefined} />}
        <Field label="Move to band" htmlFor="override-band" required error={missingBand ? "Choose the band to move to." : undefined}>
          <Select id="override-band" value={toBand} onChange={(e) => setToBand(e.target.value as typeof toBand)} aria-invalid={missingBand || undefined}>
            <option value="">Choose…</option>
            {choices.map((band) => <option key={band} value={band}>{BAND_LABEL[band]}</option>)}
          </Select>
        </Field>
        <Field label="Reason" htmlFor="override-reason" required hint="At least 20 characters." error={shortReason ? "Write at least 20 characters." : undefined}>
          <Textarea id="override-reason" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} aria-invalid={shortReason || undefined} autoFocus />
        </Field>
        <Field label="Evidence file" htmlFor="override-evidence" required hint="PDF, PNG or JPG, at most 10 MB." error={evidenceError}>
          <Input id="override-evidence" type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => void chooseFile(e.target.files?.[0])} aria-invalid={Boolean(evidenceError) || undefined} />
        </Field>
      </div>
    </Modal>
  );
}
