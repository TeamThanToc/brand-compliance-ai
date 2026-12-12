// Owner: M6 (Ownership.md). SCR-20 Guidelines library & upload (FR-RULE-01 … 03): the browser checks the PDF
// (≤ 50 MB, ≤ 200 pages), extracts each page's text with pdf.js and hashes the file; the server then runs
// the NF-BG template parser or model extraction and the rules come back as drafts for review.
import type { Guideline, GuidelineKind } from "@bcai/contracts";
import { UPLOAD_LIMITS } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { BookOpen, FileUp, FlaskConical, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Navigate } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { GuidelineStatusBadge } from "../../components/badges";
import { DataTable } from "../../components/DataTable";
import { ErrorBanner, Modal, useToast } from "../../components/feedback";
import { Button, EmptyState, Field, Input, LoadingBlock, Notice, PageHeader, Select } from "../../components/ui";
import { MOCK_MODE, api } from "../../data/client";
import { useInvalidate } from "../../data/invalidate";
import { API_ERROR_MESSAGES } from "../../lib/copy";
import { bytes, sgtDate } from "../../lib/format";
import { pdfPageTexts, sniffMime } from "../../lib/pdf";
import { isOrgAdmin } from "../../lib/permissions";
import { sha256File } from "../../lib/sha256";
import { parseNfBgPages } from "../../../../../packages/domain/src/rules/extraction";
import { uploadGuidelineFile } from "./api";

const col = createColumnHelper<Guideline>();
const columns = [
  col.accessor("code", { header: "Code", cell: (c) => <span className="font-mono text-xs font-semibold">{c.getValue()}</span> }),
  col.accessor("title", { header: "Title", cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor("versionLabel", { header: "Version" }),
  col.accessor("kind", { header: "Kind", cell: (c) => (c.getValue() === "brand" ? "Brand" : "Regulation") }),
  col.accessor("language", { header: "Lang", cell: (c) => c.getValue().toUpperCase() }),
  col.accessor("pageCount", { header: "Pages", cell: (c) => <span className="tabular">{c.getValue()}</span> }),
  col.accessor("ingestionStatus", { header: "Status", cell: (c) => <GuidelineStatusBadge status={c.getValue()} /> }),
  col.accessor("createdAt", { header: "Uploaded", cell: (c) => <span className="tabular text-muted">{sgtDate(c.getValue())}</span> }),
];

interface Form {
  code: string;
  title: string;
  versionLabel: string;
  kind: GuidelineKind;
  language: "vi" | "en";
}

type Prepared = { file: File; pageTexts: string[]; sha256: string };

function UploadDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [form, setForm] = useState<Form>({ code: "", title: "", versionLabel: "", kind: "brand", language: "vi" });
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const prepare = async (file: File | undefined) => {
    setPrepared(null);
    setProblem(null);
    if (!file) return;
    if ((await sniffMime(file)) !== "application/pdf") return setProblem(API_ERROR_MESSAGES.FILE_TYPE);
    if (file.size > UPLOAD_LIMITS.guidelineBytes) return setProblem(API_ERROR_MESSAGES.FILE_TOO_LARGE);
    try {
      const pageTexts = await pdfPageTexts(file, (done, total) => {
        if (total > UPLOAD_LIMITS.guidelinePages) throw new Error("TOO_MANY_PAGES");
        setProgress(`Reading page ${done} of ${total}`);
      });
      setProgress("Computing the SHA-256 checksum");
      setPrepared({ file, pageTexts, sha256: await sha256File(file) });
    } catch (e) {
      setProblem((e as Error).message === "TOO_MANY_PAGES" ? API_ERROR_MESSAGES.TOO_MANY_PAGES : "The PDF could not be read.");
    } finally {
      setProgress(null);
    }
  };

  const pickSample = async () => {
    setForm({ code: "NF-BG", title: "Nera Finance brand guidelines and compliance", versionLabel: "v2 (prototype)", kind: "brand", language: "vi" });
    setProgress("Fetching the sample PDF");
    const blob = await fetch("/samples/guideline-nf-bg.pdf").then((r) => r.blob());
    await prepare(new File([blob], "Sample_Brand_Nera_Finance_Guidlines_and_Compliance.pdf", { type: "application/pdf" }));
  };

  const upload = useMutation({
    mutationFn: async (p: Prepared) => {
      return uploadGuidelineFile(p.file, { ...form, fileName: p.file.name, pageCount: p.pageTexts.length, sha256: p.sha256, pageTexts: p.pageTexts });
    },
    onSuccess: async (g) => {
      await invalidate(["rules"]);
      toast(`${g.code} ${g.versionLabel} uploaded. Rule extraction has started.`);
      onClose();
    },
  });
  const templateCount = prepared && form.code.trim().toUpperCase() === "NF-BG" ? parseNfBgPages(prepared.pageTexts).length : 0;
  const ready = prepared && form.code.trim() && form.title.trim() && form.versionLabel.trim();

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !upload.isPending && onClose()}
      title="Upload guideline"
      description="A brand or regulatory PDF, at most 50 MB and 200 pages. Page text is read in your browser."
      width={600}
      footer={
        <>
          <Button onClick={onClose} disabled={upload.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={<FileUp className="size-4" aria-hidden />} disabled={!ready} loading={upload.isPending} onClick={() => prepared && upload.mutate(prepared)}>
            Upload & extract rules
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {upload.error && <ErrorBanner error={upload.error} />}
        <Field label="Guideline PDF" htmlFor="g-file" required error={problem}>
          <Input id="g-file" type="file" accept="application/pdf" className="py-1.5" onChange={(e) => void prepare(e.target.files?.[0])} />
        </Field>
        {MOCK_MODE && (
          <Button size="sm" variant="ghost" icon={<FlaskConical className="size-4" aria-hidden />} onClick={() => void pickSample()} className="self-start">
            Prototype: use the fictional NF-BG sample
          </Button>
        )}
        <p aria-live="polite" className="min-h-5 text-sm text-ink-2">
          {progress && (
            <span className="inline-flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> {progress}…
            </span>
          )}
          {prepared && !progress && `${prepared.file.name} · ${bytes(prepared.file.size)} · ${prepared.pageTexts.length} pages read`}
          {templateCount > 0 && !progress && <span> · {templateCount} template rules found</span>}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Code" htmlFor="g-code" required>
            <Input id="g-code" value={form.code} onChange={set("code")} placeholder="NF-BG" />
          </Field>
          <Field label="Version label" htmlFor="g-version" required>
            <Input id="g-version" value={form.versionLabel} onChange={set("versionLabel")} placeholder="v2" />
          </Field>
          <Field label="Language" htmlFor="g-lang">
            <Select id="g-lang" value={form.language} onChange={set("language")}>
              <option value="vi">Vietnamese</option>
              <option value="en">English</option>
            </Select>
          </Field>
        </div>
        <Field label="Title" htmlFor="g-title" required>
          <Input id="g-title" value={form.title} onChange={set("title")} />
        </Field>
        <Field label="Kind" htmlFor="g-kind">
          <Select id="g-kind" value={form.kind} onChange={set("kind")}>
            <option value="brand">Brand guideline</option>
            <option value="regulation">Regulation</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

export function GuidelinesPage() {
  const me = useMe();
  const [uploading, setUploading] = useState(false);
  const q = useQuery({
    queryKey: ["rules", "guidelines"],
    queryFn: () => api.listGuidelines(),
    // Extraction runs in the background; check again until no guideline is still being read.
    refetchInterval: (query) => (query.state.data?.some((g) => g.ingestionStatus === "pending" || g.ingestionStatus === "extracting") ? 2000 : false),
  });
  if (!isOrgAdmin(me)) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={5} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const extracting = q.data.filter((g) => g.ingestionStatus === "pending" || g.ingestionStatus === "extracting");
  return (
    <div>
      <PageHeader
        eyebrow="Rules library"
        title="Guidelines"
        subtitle="Brand and regulatory sources. Their rules are reviewed one by one before they can join a rule pack."
        actions={
          <Button variant="primary" icon={<FileUp className="size-4" aria-hidden />} onClick={() => setUploading(true)}>
            Upload guideline
          </Button>
        }
      />
      {extracting.length > 0 && (
        <Notice tone="info" className="mb-3" icon={<LoaderCircle className="size-5 animate-spin" aria-hidden />} role="status">
          Extracting rules from {extracting.map((g) => g.code).join(", ")}. This page updates by itself.
        </Notice>
      )}
      <DataTable
        data={q.data}
        columns={columns}
        caption="Guidelines"
        rowHref={(g) => `/admin/guidelines/${g.id}/rules`}
        rowLabel={(g) => `Review rules of ${g.code} ${g.title}`}
        empty={<EmptyState icon={<BookOpen className="size-8" aria-hidden />} title="No guidelines yet" body="Upload the first brand guideline PDF." />}
      />
      {uploading && <UploadDialog onClose={() => setUploading(false)} />}
    </div>
  );
}
