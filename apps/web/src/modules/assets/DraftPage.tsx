// Owner: M1 (Ownership.md). SCR-09 Draft editor (FR-ASSET-02 … 05): the submission record (channel,
// intent, market, caption, landing link) and the claim register, then Submit for scoring or Discard.
import type { Channel, Claim, Intent, VersionDetailResponse } from "@bcai/contracts";
import { UPLOAD_LIMITS } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FileText, Pencil, Plus, Save, Send, Trash } from "lucide-react";
import { useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { ArtworkViewer } from "../../components/ArtworkViewer";
import { useLeaveGuard } from "../../components/LeaveGuard";
import { VersionStatusBadge } from "../../components/badges";
import { ConfirmDialog, ErrorBanner, Modal, useToast } from "../../components/feedback";
import { Blocked, Button, Card, EmptyState, Field, Input, LoadingBlock, Mono, Notice, PageHeader, Select, Textarea } from "../../components/ui";
import { MOCK_MODE, api } from "../../data/client";
import { uploadClaim } from "./api";
import { useVersionFile } from "../../data/files";
import { measureVersion } from "../../lib/measure-artwork";
import { idempotencyKey, useInvalidate } from "../../data/invalidate";
import { API_ERROR_MESSAGES, CHANNEL_LABEL, CONFIRM, EMPTY, INTENT_LABEL } from "../../lib/copy";
import { bytes, endOfSgtDay, sgtDate, shortHash, toDateInput } from "../../lib/format";
import { sniffMime } from "../../lib/pdf";
import { can } from "../../lib/permissions";
import { useWideScreen } from "../../lib/useMediaQuery";
import { assetUrl, versionPath } from "./AssetPage";

const CAPTION_MAX = 2200;

interface RecordForm {
  channel: Channel | "";
  intent: Intent | "";
  caption: string;
  landingUrl: string;
}

const recordOf = (d: VersionDetailResponse): RecordForm => ({
  channel: d.version.channel ?? "",
  intent: d.version.intent ?? "",
  caption: d.version.caption ?? "",
  landingUrl: d.version.landingUrl ?? "",
});

function recordProblems(f: RecordForm): Partial<Record<keyof RecordForm, string>> {
  const out: Partial<Record<keyof RecordForm, string>> = {};
  if (f.caption.length > CAPTION_MAX) out.caption = `Caption must be ${CAPTION_MAX.toLocaleString("en")} characters or fewer.`;
  const url = f.landingUrl.trim();
  if (url && !/^https:\/\/[^\s]+\.[^\s]+$/.test(url)) out.landingUrl = "The landing link must start with https:// (http:// and javascript: links are refused).";
  return out;
}

// ------------------------------------------------------------------ Claim dialog

interface ClaimForm {
  text: string;
  sourceRef: string;
  sourceFileName: string;
  limits: string;
  validUntil: string;
  location: string;
}

const emptyClaim: ClaimForm = { text: "", sourceRef: "", sourceFileName: "", limits: "", validUntil: "", location: "" };
const claimFormOf = (c: Claim): ClaimForm => ({
  text: c.text,
  sourceRef: c.sourceRef,
  sourceFileName: c.sourceFileName ?? "",
  limits: c.limits ?? "",
  validUntil: toDateInput(c.validUntil),
  location: c.location ?? "",
});

function ClaimDialog({ versionId, claim, open, onClose }: { versionId: string; claim: Claim | null; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [f, setF] = useState<ClaimForm>(claim ? claimFormOf(claim) : emptyClaim);
  const [evidence, setEvidence] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const set = (k: keyof ClaimForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => {
      const input = {
        text: f.text.trim(),
        sourceRef: f.sourceRef.trim(),
        sourceFileName: f.sourceFileName || null,
        limits: f.limits.trim() || null,
        validUntil: f.validUntil ? endOfSgtDay(f.validUntil) : null,
        location: f.location.trim() || null,
      };
      return claim ? api.updateClaim(versionId, claim.id, input) : uploadClaim(versionId, input, evidence);
    },
    onSuccess: async (c) => {
      await invalidate(["assets"]);
      toast(claim ? `${c.displayId} updated.` : `${c.displayId} added to the claim register.`);
      onClose();
    },
  });
  const missingText = touched && !f.text.trim();
  const missingRef = touched && !f.sourceRef.trim();

  const pickSource = async (file: File | undefined) => {
    setFileError(null);
    setEvidence(null);
    setF((current) => ({ ...current, sourceFileName: "" }));
    if (!file) return;
    if (file.size > UPLOAD_LIMITS.evidenceBytes) return setFileError("The source file must be 10 MB or smaller.");
    const mime = await sniffMime(file);
    if (!mime) return setFileError("Use a PDF, PNG or JPG source file.");
    setEvidence(file.type === mime ? file : new File([file], file.name, { type: mime }));
    setF((current) => ({ ...current, sourceFileName: file.name }));
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={claim ? `Edit ${claim.displayId}` : "Add claim"}
      description="Record each quantified rate, fee or promotional claim shown in the artwork, with its source."
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => {
              setTouched(true);
              if (f.text.trim() && f.sourceRef.trim() && !fileError) save.mutate();
            }}
          >
            {claim ? "Save claim" : "Add claim"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {save.error && <ErrorBanner error={save.error} />}
        <Field label="Claim text" htmlFor="claim-text" required error={missingText ? "Enter the claim text." : null}>
          <Textarea id="claim-text" value={f.text} onChange={set("text")} aria-invalid={missingText || undefined} placeholder="Zero FX fees on overseas spend" />
        </Field>
        <Field label="Source reference" htmlFor="claim-ref" required hint="Fee sheet, product terms or approval memo that proves the claim." error={missingRef ? "A claim needs a source reference." : null}>
          <Input id="claim-ref" value={f.sourceRef} onChange={set("sourceRef")} aria-invalid={missingRef || undefined} placeholder="Nera Fee Sheet 2027-01" />
        </Field>
        <Field label="Source file (optional)" htmlFor={claim && !MOCK_MODE ? undefined : "claim-file"} hint={f.sourceFileName ? `Attached: ${f.sourceFileName}` : "PDF, PNG or JPG, at most 10 MB."} error={fileError}>
          {(!claim || MOCK_MODE) && <Input id="claim-file" type="file" accept="application/pdf,image/png,image/jpeg" className="py-1.5" onChange={(e) => void pickSource(e.target.files?.[0])} />}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Limits" htmlFor="claim-limits">
            <Input id="claim-limits" value={f.limits} onChange={set("limits")} placeholder="Min spend S$500" />
          </Field>
          <Field label="Valid until" htmlFor="claim-valid">
            <Input id="claim-valid" type="date" value={f.validUntil} onChange={set("validUntil")} />
          </Field>
        </div>
        <Field label="Location in the artwork" htmlFor="claim-location">
          <Input id="claim-location" value={f.location} onChange={set("location")} placeholder="Page 1, headline" />
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Editor

function DraftEditor({ detail }: { detail: VersionDetailResponse }) {
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidate();
  const wide = useWideScreen();
  const { campaign, asset, version: v, claims } = detail;
  const file = useVersionFile(v.id);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [form, setForm] = useState<RecordForm>(recordOf(detail));
  const [showProblems, setShowProblems] = useState(false);
  const [claimDialog, setClaimDialog] = useState<{ claim: Claim | null } | null>(null);
  const [deleting, setDeleting] = useState<Claim | null>(null);
  const [confirm, setConfirm] = useState<"submit" | "discard" | null>(null);
  const [discardReason, setDiscardReason] = useState("");
  const submitKey = useRef(idempotencyKey());

  const isPreparer = v.preparedBy === me.user.id;
  // The preparer or a campaign Admin may discard (FR-ASSET-05); can() alone would also admit other Makers.
  const canDiscard = isPreparer || (can(me, "version.discard", campaign.id) && (me.campaignRoles[campaign.id] ?? []).includes("admin"));
  const active = campaign.status === "active";
  const editable = isPreparer && active;
  const saved = recordOf(detail);
  const dirty = (Object.keys(form) as (keyof RecordForm)[]).some((k) => form[k] !== saved[k]);
  const problems = recordProblems(form);
  const hasProblems = Object.keys(problems).length > 0;
  const set = (k: keyof RecordForm) => (e: { target: { value: string } }) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const versionHome = versionPath(campaign.id, asset.id, v.id);
  // Leaving with an unsaved record asks first (bug report item 15).
  const leaveGuard = useLeaveGuard(editable && dirty);

  const saveRecord = () =>
    api.updateSubmissionRecord(v.id, {
      channel: form.channel as Channel,
      intent: form.intent as Intent,
      caption: form.caption || null,
      landingUrl: form.landingUrl.trim() || null,
    });

  const save = useMutation({
    mutationFn: saveRecord,
    onSuccess: async () => {
      await invalidate(["assets"]);
      toast("Submission record saved.");
    },
  });
  const submit = useMutation({
    mutationFn: async () => {
      if (dirty) await saveRecord();
      // The pixel rules are measured here, because the server never opens a file (ADR-014, ADR-071).
      return api.submitVersion(v.id, submitKey.current, await measureVersion(v.id, form.channel as Channel));
    },
    onSuccess: async (sv) => {
      // Allowed before the refetch: the frozen version redirects away from this page by itself.
      leaveGuard.allowLeave();
      await invalidate();
      toast(`${sv.displayRef} submitted. AI scoring has started.`);
      void navigate(versionHome);
    },
  });
  const discard = useMutation({
    mutationFn: () => api.discardDraft(v.id, discardReason.trim() || undefined),
    onSuccess: async (dv) => {
      // Leave first: once the refetch says "discarded", this page sends the person to the version, which has no upload button.
      leaveGuard.allowLeave();
      await navigate(assetUrl(campaign.id, asset.id));
      toast(`${dv.displayRef} discarded. It stays in the version history.`);
      await invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: (c: Claim) => api.deleteClaim(v.id, c.id),
    onSuccess: async () => {
      await invalidate(["assets"]);
      toast("Claim removed.");
      setDeleting(null);
    },
  });

  const submitBlocked = !active
    ? API_ERROR_MESSAGES.CAMPAIGN_INACTIVE
    : !form.channel || !form.intent
      ? "Choose the channel and the intent first"
      : hasProblems
        ? "Correct the highlighted fields first"
        : null;

  const viewer = (
    <ArtworkViewer
      fileUrl={file.data?.url ?? null}
      linkFailed={file.isError}
      onReload={file.refetch}
      mime={v.mime}
      pageCount={v.pageCount}
      currentPage={page}
      zoom={zoom}
      highlights={[]}
      selectedFindingId={null}
      onPageChange={setPage}
      onZoomChange={setZoom}
      height="min(72vh, 820px)"
      label={`${v.displayRef} artwork`}
    />
  );

  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Home", to: "/" },
          { label: campaign.name, to: `/campaigns/${campaign.id}` },
          { label: asset.displayId, to: assetUrl(campaign.id, asset.id) },
          { label: `v${v.versionNo} draft` },
        ]}
        title={
          <>
            <span className="font-mono">{v.displayRef}</span> {asset.name}
          </>
        }
        meta={
          <>
            <VersionStatusBadge status={v.status} />
            <span className="text-sm text-muted break-all">
              {v.fileName} · {bytes(v.sizeBytes)} · {v.pageCount} {v.pageCount === 1 ? "page" : "pages"}
            </span>
            <Mono className="text-muted" title={v.sha256}>
              SHA-256 {shortHash(v.sha256)}
            </Mono>
            <span className="text-sm text-muted">Prepared by {detail.preparerName}</span>
          </>
        }
      />

      {!isPreparer && (
        <Notice tone="info" className="mb-4" title="Read-only draft">
          Only the preparer ({detail.preparerName}) can edit and submit this draft.{canDiscard ? " As a campaign Admin you can discard it." : ""}
        </Notice>
      )}
      {!active && (
        <Notice tone="review" className="mb-4" title="Campaign is not active">
          {API_ERROR_MESSAGES.CAMPAIGN_INACTIVE}
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,45fr)_minmax(0,55fr)]">
        <div className="min-w-0">
          {wide ? (
            <div className="lg:sticky lg:top-20">{viewer}</div>
          ) : (
            <details className="rounded-lg border border-line bg-surface p-3" open>
              <summary className="cursor-pointer font-medium">Artwork preview</summary>
              <div className="mt-3">{viewer}</div>
            </details>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Card title="Submission record">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setShowProblems(true);
                if (!hasProblems && form.channel && form.intent) save.mutate();
              }}
            >
              <fieldset disabled={!editable} className="flex flex-col gap-3">
                <legend className="sr-only">Submission record</legend>
                {save.error && <ErrorBanner error={save.error} onDismiss={() => save.reset()} />}
                <Field label="Market" htmlFor="rec-market" hint="Singapore is the only market in this release.">
                  <Input id="rec-market" value="SG (fixed)" readOnly disabled />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Channel" htmlFor="rec-channel" required>
                    <Select id="rec-channel" value={form.channel} onChange={set("channel")}>
                      <option value="">Choose…</option>
                      {Object.keys(CHANNEL_LABEL).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Intent" htmlFor="rec-intent" required>
                    <Select id="rec-intent" value={form.intent} onChange={set("intent")}>
                      <option value="">Choose…</option>
                      {Object.entries(INTENT_LABEL).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field
                  label={`Caption (${form.caption.length.toLocaleString("en")}/${CAPTION_MAX.toLocaleString("en")})`}
                  htmlFor="rec-caption"
                  hint="The text posted with the artwork, if any."
                  error={showProblems || form.caption.length > CAPTION_MAX ? problems.caption : null}
                >
                  <Textarea id="rec-caption" rows={4} value={form.caption} onChange={set("caption")} aria-invalid={Boolean(problems.caption) || undefined} />
                </Field>
                <span className="sr-only" aria-live="polite">
                  {form.caption.length >= 2100 ? `${Math.max(0, CAPTION_MAX - form.caption.length)} characters left` : ""}
                </span>
                <Field label="Landing link" htmlFor="rec-url" hint="Must start with https://." error={showProblems ? problems.landingUrl : null}>
                  <Input id="rec-url" type="url" inputMode="url" value={form.landingUrl} onChange={set("landingUrl")} placeholder="https://nera.example.com/offer" aria-invalid={(showProblems && Boolean(problems.landingUrl)) || undefined} />
                </Field>
                {editable && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" icon={<Save className="size-4" aria-hidden />} loading={save.isPending} disabled={!dirty || !form.channel || !form.intent}>
                      Save record
                    </Button>
                    <span className="text-xs text-muted">{dirty ? "Unsaved changes — Submit also saves them." : "All changes saved."}</span>
                  </div>
                )}
              </fieldset>
            </form>
          </Card>

          <Card
            title={
              <h3 className="text-h3">
                Claim register <span className="text-sm font-normal text-muted">({claims.length})</span>
              </h3>
            }
            actions={
              editable && (
                <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setClaimDialog({ claim: null })}>
                  Add claim
                </Button>
              )
            }
          >
            {claims.length === 0 ? (
              <EmptyState icon={<FileText className="size-6" aria-hidden />} title="No claims yet" body={EMPTY.claims} />
            ) : (
              <ul className="flex flex-col divide-y divide-matte">
                {claims.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <p>
                        <span className="font-mono text-xs font-semibold">{c.displayId}</span> <span className="text-plain">“{c.text}”</span>
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
                        <span>Source: {c.sourceRef}</span>
                        {c.sourceFileName && <span>File: {c.sourceFileName}</span>}
                        {c.limits && <span>Limits: {c.limits}</span>}
                        {c.validUntil && <span>Valid until {sgtDate(c.validUntil)}</span>}
                        {c.location && <span>At: {c.location}</span>}
                      </p>
                    </div>
                    {editable && (
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" icon={<Pencil className="size-4" aria-hidden />} aria-label={`Edit ${c.displayId}`} onClick={() => setClaimDialog({ claim: c })} />
                        <Button size="sm" variant="ghost" icon={<Trash className="size-4" aria-hidden />} aria-label={`Remove ${c.displayId}`} onClick={() => setDeleting(c)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="flex flex-col-reverse gap-3 rounded-lg border border-line bg-surface p-4 sm:flex-row sm:items-start sm:justify-between">
            {canDiscard ? (
              <Button variant="secondary" className="text-fail-text" icon={<Trash className="size-4" aria-hidden />} onClick={() => setConfirm("discard")}>
                Discard draft
              </Button>
            ) : (
              <span />
            )}
            {isPreparer && (
              <Blocked reason={submitBlocked}>
                <Button
                  variant="primary"
                  icon={<Send className="size-4" aria-hidden />}
                  disabled={Boolean(submitBlocked)}
                  onClick={() => {
                    submitKey.current = idempotencyKey();
                    submit.reset();
                    setConfirm("submit");
                  }}
                >
                  Submit for scoring
                </Button>
              </Blocked>
            )}
          </div>
        </div>
      </div>

      {claimDialog && <ClaimDialog key={claimDialog.claim?.id ?? "new"} versionId={v.id} claim={claimDialog.claim} open onClose={() => setClaimDialog(null)} />}

      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Remove ${deleting?.displayId ?? "claim"}?`}
        body="The claim leaves the register of this draft."
        confirmLabel="Remove claim"
        variant="destructive"
        isSubmitting={remove.isPending}
        error={remove.error}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onCancel={() => {
          setDeleting(null);
          remove.reset();
        }}
      />
      <ConfirmDialog
        open={confirm === "submit"}
        title="Submit for scoring"
        body={CONFIRM.submit(v.displayRef)}
        confirmLabel="Submit"
        isSubmitting={submit.isPending}
        error={submit.error}
        onConfirm={() => submit.mutate()}
        onCancel={() => setConfirm(null)}
      >
        <p className="text-sm text-muted">
          Channel <strong>{form.channel}</strong> · intent <strong>{form.intent ? INTENT_LABEL[form.intent] : "—"}</strong> · {claims.length} {claims.length === 1 ? "claim" : "claims"}
        </p>
        {submit.isPending && <p className="text-sm text-muted" role="status">Measuring the artwork, then submitting. This can take a few seconds per page.</p>}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "discard"}
        title="Discard draft"
        body={CONFIRM.discard(v.displayRef)}
        confirmLabel="Discard draft"
        variant="destructive"
        isSubmitting={discard.isPending}
        error={discard.error}
        onConfirm={() => discard.mutate()}
        onCancel={() => {
          setConfirm(null);
          discard.reset();
        }}
      >
        <Field label="Reason (optional)" htmlFor="discard-reason">
          <Textarea id="discard-reason" rows={2} value={discardReason} onChange={(e) => setDiscardReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
      {leaveGuard.dialog}
    </div>
  );
}

export function DraftPage() {
  const { versionId = "" } = useParams();
  const q = useQuery({ queryKey: ["assets", "version", versionId], queryFn: () => api.getVersionDetail(versionId) });
  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  // After Submit or Discard the record is frozen: show the version page instead (FR-ASSET-04).
  if (d.version.status !== "draft") return <Navigate to={versionPath(d.campaign.id, d.asset.id, d.version.id)} replace />;
  return <DraftEditor key={`${d.version.id}|${d.version.statusChangedAt}`} detail={d} />;
}
