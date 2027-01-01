// Owner: M1 (Ownership.md). SCR-08 Upload new version (FR-ASSET-01): the data notice comes before the file
// picker; the browser checks the leading bytes, the size and the PDF page count, hashes the file with
// Web Crypto, then creates the draft and opens the draft editor.
import { UPLOAD_LIMITS, type ApiErrorCode } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, FileUp, FlaskConical, LoaderCircle, Upload } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { nameMatchesType } from "../../../../../packages/domain/src/assets/file-type";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { DataNoticeBanner, ErrorBanner, useToast } from "../../components/feedback";
import { Button, Card, LinkButton, LoadingBlock, Notice, PageHeader, Select, cx } from "../../components/ui";
import { MOCK_MODE, api } from "../../data/client";
import { idempotencyKey, useInvalidate } from "../../data/invalidate";
import { API_ERROR_MESSAGES, NOTICES } from "../../lib/copy";
import { bytes, shortHash } from "../../lib/format";
import { pdfPageCount, sniffMime } from "../../lib/pdf";
import { can } from "../../lib/permissions";
import { sha256File } from "../../lib/sha256";
import { DEMO_SAMPLES, uploadVersionFile } from "./api";
import { assetUrl, versionPath } from "./AssetPage";

type Mime = "image/png" | "image/jpeg" | "application/pdf";

interface Checked {
  file: File;
  mime: Mime;
  pageCount: number;
  sha256: string;
  key: string;
}

type Phase = { kind: "idle" } | { kind: "checking"; step: string } | { kind: "error"; code: ApiErrorCode } | { kind: "ready"; checked: Checked };

async function checkFile(file: File, onStep: (s: string) => void): Promise<Checked | ApiErrorCode> {
  onStep("Reading the file type");
  const mime = await sniffMime(file);
  if (!mime || !nameMatchesType(file.name, mime)) return "FILE_TYPE";
  if (file.size > UPLOAD_LIMITS.assetBytes) return "FILE_TOO_LARGE";
  let pageCount = 1;
  if (mime === "application/pdf") {
    onStep("Counting PDF pages");
    try {
      pageCount = await pdfPageCount(file);
    } catch {
      return "FILE_TYPE";
    }
    if (pageCount > UPLOAD_LIMITS.assetPages) return "TOO_MANY_PAGES";
  }
  onStep("Computing the SHA-256 checksum");
  const sha256 = await sha256File(file);
  return { file, mime, pageCount, sha256, key: idempotencyKey() };
}

export function UploadPage() {
  const { campaignId = "", assetId = "" } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidate();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);
  const [sample, setSample] = useState("");
  const q = useQuery({ queryKey: ["assets", "asset", assetId], queryFn: () => api.getAssetWithVersions(campaignId, assetId) });

  const upload = useMutation({
    mutationFn: async (c: Checked) => {
      return uploadVersionFile(assetId, c.file, { fileName: c.file.name, mime: c.mime, sizeBytes: c.file.size, pageCount: c.pageCount, sha256: c.sha256, idempotencyKey: c.key });
    },
    onSuccess: async (v) => {
      await invalidate();
      toast(`${v.displayRef} created as a draft. Fill in the record, then submit.`);
      void navigate(`${versionPath(campaignId, assetId, v.id)}/draft`);
    },
  });

  const choose = async (file: File | undefined) => {
    if (!file) return;
    upload.reset();
    setPhase({ kind: "checking", step: "Reading the file type" });
    const r = await checkFile(file, (step) => setPhase({ kind: "checking", step }));
    setPhase(typeof r === "string" ? { kind: "error", code: r } : { kind: "ready", checked: r });
  };

  const pickSample = async (key: string) => {
    const s = DEMO_SAMPLES.find((x) => x.key === key);
    if (!s) return;
    setSample(key);
    setPhase({ kind: "checking", step: "Fetching the sample file" });
    const blob = await fetch(`/samples/${s.key}.pdf`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("missing sample"))));
    await choose(new File([blob], s.fileName, { type: "application/pdf" }));
  };

  if (q.isPending) return <LoadingBlock rows={5} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const { asset, campaign, versions, canCreateNewVersion, newVersionBlockedReason } = q.data;
  if (!can(me, "version.upload", campaignId)) return <Navigate to="/403" replace />;

  const latest = versions.find((v) => v.isLatest)?.version;
  const nextNo = asset.versionCounter + 1;
  const busy = phase.kind === "checking" || upload.isPending;
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) void choose(e.dataTransfer.files[0]);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        crumbs={[
          { label: "Home", to: "/" },
          { label: campaign.name, to: `/campaigns/${campaignId}` },
          { label: asset.displayId, to: assetUrl(campaignId, assetId) },
          { label: "Upload" },
        ]}
        title={`Upload v${nextNo} for ${asset.displayId} ${asset.name}`}
      />

      {!canCreateNewVersion ? (
        <Notice tone="review" title="Upload is not available">
          {newVersionBlockedReason}
          <div className="mt-3">
            <LinkButton size="sm" to={assetUrl(campaignId, assetId)}>
              Back to {asset.displayId}
            </LinkButton>
          </div>
        </Notice>
      ) : (
        <Card>
          <div className="flex flex-col gap-4">
            {/* The notice sits before the picker in the DOM and is always shown (AC-ASSET-01.6). */}
            <DataNoticeBanner noticeText={NOTICES.uploadData} />
            {latest?.status === "approved" && (
              <Notice tone="review" title={`Uploading creates v${nextNo} and supersedes v${latest.versionNo}`}>
                v{latest.versionNo} is approved but not released. Its approval is marked Superseded and the campaign Admins are told.
              </Notice>
            )}

            <div>
              <label htmlFor={inputId} className="text-sm font-medium text-ink-2">
                File (PNG, JPG or PDF · at most 20 MB · a PDF at most 20 pages)
              </label>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={cx("mt-1 flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-6 py-8 text-center", dragging ? "border-brand bg-info-bg" : "border-control bg-canvas")}
              >
                <FileUp className="size-8 text-faint" aria-hidden />
                <p className="text-ink-2">Drag a file here, or</p>
                <Button disabled={busy} onClick={() => inputRef.current?.click()}>
                  Choose file
                </Button>
                <input
                  ref={inputRef}
                  id={inputId}
                  type="file"
                  accept="image/png,image/jpeg,application/pdf"
                  className="sr-only"
                  onChange={(e) => {
                    void choose(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <p className="text-xs text-muted">The type is read from the file's first bytes, and the name must match it.</p>
              </div>
            </div>

            {MOCK_MODE && (
              <div className="flex flex-wrap items-end gap-2 rounded-md border border-line bg-subtle px-3 py-2">
                <FlaskConical className="mb-2 size-4 text-muted" aria-hidden />
                <label className="flex flex-col gap-1 text-sm text-ink-2">
                  <span>Prototype: use a fictional Nera sample file</span>
                  <Select value={sample} disabled={busy} onChange={(e) => void pickSample(e.target.value)} className="min-w-72">
                    <option value="">Choose a sample…</option>
                    {DEMO_SAMPLES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            )}

            <div aria-live="polite" className="min-h-6">
              {phase.kind === "checking" && (
                <p className="flex items-center gap-2 text-sm text-ink-2">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden /> {phase.step}…
                </p>
              )}
              {phase.kind === "error" && <Notice tone="fail" title={phase.code}>{API_ERROR_MESSAGES[phase.code]}</Notice>}
              {phase.kind === "ready" && (
                <dl className="grid gap-x-6 gap-y-2 rounded-md border border-pass-border bg-pass-bg/50 px-4 py-3 text-sm sm:grid-cols-2">
                  <div className="sm:col-span-2 flex items-center gap-2 font-semibold text-pass-text">
                    <CircleCheck className="size-4" aria-hidden /> File passed the browser checks
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Selected</dt>
                    <dd className="break-all">{phase.checked.file.name}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Size · pages</dt>
                    <dd className="tabular">
                      {bytes(phase.checked.file.size)} · {phase.checked.pageCount} {phase.checked.pageCount === 1 ? "page" : "pages"} · {phase.checked.mime}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted">Browser SHA-256</dt>
                    <dd className="font-mono text-xs break-all" title={phase.checked.sha256}>
                      {phase.checked.sha256}
                    </dd>
                  </div>
                </dl>
              )}
              {upload.isPending && (
                <p className="mt-2 flex items-center gap-2 text-sm text-ink-2">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden /> Uploading {phase.kind === "ready" ? shortHash(phase.checked.sha256) : ""}…
                </p>
              )}
            </div>

            {upload.error && <ErrorBanner error={upload.error} onDismiss={() => upload.reset()} />}

            <div className="flex flex-col-reverse gap-2 border-t border-matte pt-4 sm:flex-row sm:justify-between">
              <LinkButton to={assetUrl(campaignId, assetId)}>Cancel</LinkButton>
              <Button
                variant="primary"
                icon={<Upload className="size-4" aria-hidden />}
                disabled={phase.kind !== "ready"}
                loading={upload.isPending}
                onClick={() => phase.kind === "ready" && upload.mutate(phase.checked)}
              >
                Upload & create draft
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
