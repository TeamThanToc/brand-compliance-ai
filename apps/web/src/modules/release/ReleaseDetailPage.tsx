// Owner: M4 (Ownership.md). SCR-16 Release detail (FR-REL-04, 05, 06): the immutable manifest and the three
// export files (released file, manifest JSON, HTML summary).
import type { ReleaseRecord } from "@bcai/contracts";
import { useQuery } from "@tanstack/react-query";
import { Download, FileJson, FileText, Lock } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { BandBadge, Pill } from "../../components/badges";
import { ErrorBanner } from "../../components/feedback";
import { Button, Card, LoadingBlock, Meta, Mono, PageHeader } from "../../components/ui";
import { downloadVersionFile } from "../../data/files";
import { api } from "../../data/client";
import { BAND_LABEL, CHECK_LABEL, CHECK_NO, CHECK_ORDER } from "../../lib/copy";
import { bytes, utcStamp } from "../../lib/format";
import { summaryHtml } from "./summary";

function saveBlob(content: string, type: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A real export URL is opened; the prototype's mock:// links are built in the browser instead. */
function openExport(url: string, fallback: () => void) {
  if (url.startsWith("mock://")) fallback();
  else window.open(url, "_blank", "noopener");
}

export function ReleaseDetailPage() {
  const { releaseId = "" } = useParams();
  const q = useQuery({ queryKey: ["release", "detail", releaseId], queryFn: () => api.getReleaseDetail(releaseId) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (q.isPending) return <LoadingBlock rows={6} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const r = q.data;
  const m = r.manifest;
  const f = r.exportFiles;

  const downloadAsset = () => {
    setBusy(true);
    setError(null);
    const run = f.releasedAssetUrl.startsWith("mock://") ? downloadVersionFile(r.versionId, f.releasedAssetFileName) : Promise.resolve(void window.open(f.releasedAssetUrl, "_blank", "noopener"));
    run.catch(setError).finally(() => setBusy(false));
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        crumbs={[{ label: "Releases", to: "/releases" }, { label: m.displayId }]}
        title={
          <>
            Release <span className="font-mono">{m.displayId}</span> · {m.assetDisplayId} v{m.versionNo}
          </>
        }
        meta={
          <>
            <Pill tone="pass" icon={Lock} label="Released & locked" size="md" />
            <span className="text-sm text-muted">
              Released by {m.releasedByName} · {m.releasedAtSgt} ({utcStamp(m.releasedAtUtc)})
            </span>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <Card title="Manifest">
          <Meta
            columns={2}
            items={[
              { label: "Campaign", value: m.campaignName },
              { label: "Asset", value: `${m.assetDisplayId} ${m.assetName} · v${m.versionNo}` },
              { label: "Approval", value: `${m.approvalDisplayId} (${m.approvingCheckerName})` },
              { label: "File", value: `${m.mime} · ${bytes(m.sizeBytes)}` },
              {
                label: "SHA-256 (matches the stored file and the version)",
                value: <Mono className="break-all text-ink">{m.fileSha256}</Mono>,
              },
              {
                label: "Models and prompts",
                value: (
                  <ul>
                    {m.modelsAndPrompts.map((x) => (
                      <li key={x.checkType} className="font-mono text-xs">
                        {x.checkType}: {x.modelId} · {x.promptVersion}
                      </li>
                    ))}
                  </ul>
                ),
              },
            ]}
          />
          <table className="mt-4 w-full text-sm">
            <caption className="sr-only">Final band and rule pack of each check</caption>
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1 font-medium">Check</th>
                <th className="py-1 font-medium">Final band</th>
                <th className="py-1 font-medium">Rule pack</th>
              </tr>
            </thead>
            <tbody>
              {CHECK_ORDER.map((ct) => (
                <tr key={ct} className="border-t border-matte">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {CHECK_NO[ct]} {CHECK_LABEL[ct]}
                  </th>
                  <td className="py-1.5">
                    <BandBadge band={m.finalBands[ct]} />
                  </td>
                  <td className="py-1.5 font-mono text-xs">{m.packsPerCheck[ct]}</td>
                </tr>
              ))}
              <tr className="border-t border-matte">
                <th scope="row" className="py-1.5 text-left font-semibold">
                  Overall
                </th>
                <td className="py-1.5">
                  <BandBadge band={m.finalBands.overall} />
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        </Card>

        <Card title="Export package (3 files)">
          {error ? <ErrorBanner error={error} onDismiss={() => setError(null)} className="mb-3" /> : null}
          <ol className="flex flex-col gap-2">
            <li className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">1. {f.releasedAssetFileName}</span>
              <Button size="sm" icon={<Download className="size-4" aria-hidden />} loading={busy} onClick={downloadAsset}>
                Download released file
              </Button>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-2">
              <span>2. {f.manifestJsonFileName}</span>
              <Button size="sm" icon={<FileJson className="size-4" aria-hidden />} onClick={() => openExport(f.manifestJsonUrl, () => saveBlob(JSON.stringify(m, null, 2), "application/json", f.manifestJsonFileName))}>
                Download manifest JSON
              </Button>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-2">
              <span>3. {f.htmlSummaryFileName}</span>
              <Button size="sm" icon={<FileText className="size-4" aria-hidden />} onClick={() => openExport(f.htmlSummaryUrl, () => saveBlob(summaryHtml(r), "text/html", f.htmlSummaryFileName))}>
                Download HTML summary
              </Button>
            </li>
          </ol>
          <p className="mt-3 text-xs text-muted">Download links are signed, bound to you and this version, and valid for 5 minutes.</p>
        </Card>
      </div>
    </div>
  );
}
