import { api } from "../../data/client";
// Owner: M1 (Ownership.md). SCR-11 Version comparison (FR-ASSET-07, ADR-049): the version against its
// predecessor side by side (page, zoom and pan locked together) or as an opacity overlay, with the
// metadata, claim, score and finding differences. View changes are client state only.
import type { Band, CheckType, VersionComparisonResponse, VersionDetailResponse } from "@bcai/contracts";
import { useQuery } from "@tanstack/react-query";
import { Columns2, Layers, Link2, Link2Off, Monitor } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { ArtworkViewer } from "../../components/ArtworkViewer";
import { BandBadge, Pill, VersionStatusBadge } from "../../components/badges";
import { Card, LinkButton, LoadingBlock, Notice, PageHeader, cx } from "../../components/ui";
import { useVersionFile } from "../../data/files";
import { CHECK_LABEL, CHECK_NO, INTENT_LABEL, NOTICES } from "../../lib/copy";
import { useWideScreen } from "../../lib/useMediaQuery";
import { assetUrl, versionPath } from "./AssetPage";

type Pos = { x: number; y: number };
type ViewState = { page: number; zoom: number };

const FIELD_LABEL = { channel: "Channel", intent: "Intent", caption: "Caption", landingUrl: "Landing link" } as const;

const fieldValue = (field: keyof typeof FIELD_LABEL, v: string | null) =>
  v === null || v === "" ? <span className="text-faint italic">empty</span> : field === "intent" ? (INTENT_LABEL[v as keyof typeof INTENT_LABEL] ?? v) : <span className="text-plain">{v}</span>;

function DiffPill({ status }: { status: "added" | "removed" | "changed" | "unchanged" | "new" | "resolved" }) {
  // Full class names so Tailwind generates them.
  const map = {
    added: ["Added", "bg-info-bg text-info-text border-info-border"],
    new: ["New", "bg-fail-bg text-fail-text border-fail-border"],
    removed: ["Removed", "bg-na-bg text-na-text border-na-border"],
    resolved: ["Resolved", "bg-pass-bg text-pass-text border-pass-border"],
    changed: ["Changed", "bg-review-bg text-review-text border-review-border"],
    unchanged: ["Unchanged", "bg-subtle text-muted border-line"],
  } as const;
  const [label, tone] = map[status];
  return <span className={cx("inline-flex rounded-full border px-2 text-xs font-semibold", tone)}>{label}</span>;
}

/** A band a Checker overrode is labelled "Overridden", as on the version page (FR-REV-03), so a low score next to PASS is explained. */
const overridden = (detail: VersionDetailResponse, checkType: CheckType) => detail.decisions.some((x) => x.kind === "override" && x.checkType === checkType);

function ScoreLine({ side, diffs, detail }: { side: "previous" | "current"; diffs: VersionComparisonResponse["scoreDiffs"]; detail: VersionDetailResponse }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {diffs.map((d) => {
        const band: Band | null = side === "previous" ? d.previousBand : d.currentBand;
        const score = side === "previous" ? d.previousScore : d.currentScore;
        const delta = side === "current" && d.previousScore !== null && d.currentScore !== null ? d.currentScore - d.previousScore : null;
        return (
          <li key={d.checkType} className="flex items-center gap-1.5">
            <span className="text-muted">Check {CHECK_NO[d.checkType]}</span>
            <BandBadge band={band} isOverride={overridden(detail, d.checkType)} />
            <span className="tabular">{score ?? "—"}</span>
            {delta !== null && delta !== 0 && <span className={cx("text-xs font-semibold tabular", delta > 0 ? "text-pass-text" : "text-fail-text")}>({delta > 0 ? `+${delta}` : delta})</span>}
          </li>
        );
      })}
    </ul>
  );
}

function PaneTitle({ label, d }: { label: string; d: VersionDetailResponse }) {
  return (
    <h2 className="flex flex-wrap items-center gap-2 text-h3">
      {label}: <span className="font-mono">v{d.version.versionNo}</span>
      <VersionStatusBadge status={d.version.status} isSuperseded={d.isSuperseded} />
    </h2>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card title={<h2 className="text-h3">{title}</h2>}>
      {children}
    </Card>
  );
}

export function ComparePage() {
  const { versionId = "" } = useParams();
  const wide = useWideScreen();
  const q = useQuery({ queryKey: ["assets", "compare", versionId], queryFn: () => api.getVersionComparison(versionId) });
  const prevFile = useVersionFile(q.data?.previous.version.id);
  const curFile = useVersionFile(q.data?.current.version.id);
  const [sync, setSync] = useState(true);
  const [mode, setMode] = useState<"side" | "overlay">("side");
  const [opacity, setOpacity] = useState(50);
  const [left, setLeft] = useState<ViewState>({ page: 1, zoom: 1 });
  const [right, setRight] = useState<ViewState>({ page: 1, zoom: 1 });
  const [scroll, setScroll] = useState<Pos | null>(null);

  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const { previous: p, current: c, metadataChanges, claimDiffs, scoreDiffs, findingDiffs, channelMatched } = q.data;
  const campaignId = c.campaign.id;
  const assetId = c.asset.id;
  const r = sync ? left : right;
  const setR = sync ? setLeft : setRight;
  const changedClaims = claimDiffs.filter((d) => d.status !== "unchanged");

  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Home", to: "/" },
          { label: c.campaign.name, to: `/campaigns/${campaignId}` },
          { label: c.asset.displayId, to: assetUrl(campaignId, assetId) },
          { label: `v${c.version.versionNo}`, to: versionPath(campaignId, assetId, c.version.id) },
          { label: "Compare" },
        ]}
        title={
          <>
            Compare <span className="font-mono">{c.asset.displayId}</span>: v{p.version.versionNo} vs v{c.version.versionNo}
          </>
        }
        meta={
          <>
            <VersionStatusBadge status={p.version.status} isSuperseded={p.isSuperseded} />
            <span className="text-muted">→</span>
            <VersionStatusBadge status={c.version.status} isSuperseded={c.isSuperseded} />
            {channelMatched ? <span className="text-sm text-muted">Same channel: {channelMatched}</span> : <span className="text-sm text-review-text">The channel changed between versions</span>}
          </>
        }
        actions={
          <LinkButton size="sm" to={versionPath(campaignId, assetId, c.version.id)}>
            Open v{c.version.versionNo}
          </LinkButton>
        }
      />

      {!wide && (
        <Notice tone="info" icon={<Monitor className="size-5" aria-hidden />} className="mb-4">
          {NOTICES.narrowCompare}
        </Notice>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-4 rounded-lg border border-line bg-surface px-4 py-2.5" role="group" aria-label="Comparison controls">
        <fieldset className="flex items-center gap-1">
          <legend className="sr-only">Mode</legend>
          {(
            [
              ["side", "Side by side", Columns2],
              ["overlay", "Overlay", Layers],
            ] as const
          ).map(([m, label, Icon]) => (
            <label key={m} className={cx("inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm", mode === m ? "border-brand bg-info-bg text-ink" : "border-line text-ink-2")}>
              <input type="radio" name="compare-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
              <Icon className="size-4" aria-hidden /> {label}
            </label>
          ))}
        </fieldset>
        {mode === "side" ? (
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-brand"
              checked={sync}
              onChange={(e) => {
                setSync(e.target.checked);
                if (e.target.checked) setScroll(null);
                else setRight(left);
              }}
            />
            {sync ? <Link2 className="size-4" aria-hidden /> : <Link2Off className="size-4" aria-hidden />}
            Lock page, zoom and pan
          </label>
        ) : (
          <label className="inline-flex items-center gap-2 text-sm">
            v{p.version.versionNo}
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              aria-label={`Opacity of v${c.version.versionNo} over v${p.version.versionNo}`}
              aria-valuetext={`${opacity}% current version opacity`}
              className="w-40 accent-brand"
            />
            v{c.version.versionNo} <span className="w-10 tabular text-muted">{opacity}%</span>
          </label>
        )}
      </div>

      {mode === "side" ? (
        <div className={cx("grid gap-4", wide ? "grid-cols-2" : "grid-cols-1")}>
          {(
            [
              ["Previous", p, prevFile, left, setLeft],
              ["Current", c, curFile, r, setR],
            ] as const
          ).map(([label, d, file, st, setSt]) => (
            <section key={label} aria-label={`${label} version v${d.version.versionNo}`} className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-surface p-3">
              <PaneTitle label={label} d={d} />
              <ArtworkViewer
                fileUrl={file.data?.url ?? null}
                linkFailed={file.isError}
                onReload={file.refetch}
                mime={d.version.mime}
                pageCount={d.version.pageCount}
                currentPage={Math.min(st.page, d.version.pageCount)}
                zoom={st.zoom}
                highlights={[]}
                selectedFindingId={null}
                onPageChange={(page) => setSt((x) => ({ ...x, page }))}
                onZoomChange={(zoom) => setSt((x) => ({ ...x, zoom }))}
                scroll={sync ? scroll : null}
                onScroll={sync ? setScroll : undefined}
                height="min(62vh, 680px)"
                showRegionList={false}
                label={`${label} v${d.version.versionNo}`}
              />
              <ScoreLine side={label === "Previous" ? "previous" : "current"} diffs={scoreDiffs} detail={d} />
            </section>
          ))}
        </div>
      ) : (
        <section aria-label="Overlay" className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
          <h2 className="text-h3">
            v{c.version.versionNo} over v{p.version.versionNo} at {opacity}%
          </h2>
          <ArtworkViewer
            fileUrl={prevFile.data?.url ?? null}
            linkFailed={prevFile.isError}
            onReload={prevFile.refetch}
            mime={p.version.mime}
            pageCount={Math.max(p.version.pageCount, c.version.pageCount)}
            currentPage={left.page}
            zoom={left.zoom}
            highlights={[]}
            selectedFindingId={null}
            onPageChange={(page) => setLeft((x) => ({ ...x, page }))}
            onZoomChange={(zoom) => setLeft((x) => ({ ...x, zoom }))}
            overlay={curFile.data ? { url: curFile.data.url, mime: c.version.mime, opacity: opacity / 100 } : null}
            height="min(70vh, 760px)"
            showRegionList={false}
            label="Overlay"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <ScoreLine side="previous" diffs={scoreDiffs} detail={p} />
            <ScoreLine side="current" diffs={scoreDiffs} detail={c} />
          </div>
        </section>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Section title="Submission record changes">
          {metadataChanges.length === 0 ? (
            <p className="text-muted">The channel, intent, caption and landing link are unchanged.</p>
          ) : (
            <dl className="flex flex-col gap-3">
              {metadataChanges.map((m) => (
                <div key={m.field}>
                  <dt className="text-sm font-semibold">{FIELD_LABEL[m.field]} changed</dt>
                  <dd className="mt-1 grid gap-1 text-sm sm:grid-cols-2">
                    <span className="rounded-md bg-fail-bg/60 px-2 py-1">
                      <span className="sr-only">Before: </span>
                      {fieldValue(m.field, m.previousValue)}
                    </span>
                    <span className="rounded-md bg-pass-bg/60 px-2 py-1">
                      <span className="sr-only">After: </span>
                      {fieldValue(m.field, m.currentValue)}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Section>

        <Section title="Claim register changes">
          {changedClaims.length === 0 ? (
            <p className="text-muted">No claims were added, removed or changed{claimDiffs.length ? ` (${claimDiffs.length} unchanged)` : ""}.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {changedClaims.map((d, i) => (
                <li key={`${d.displayId}-${i}`} className="text-sm">
                  <div className="flex items-center gap-2">
                    <DiffPill status={d.status} /> <span className="font-mono text-xs font-semibold">{d.displayId}</span>
                  </div>
                  {d.previousText && d.status !== "added" && <p className={cx("mt-1 text-plain", d.status !== "unchanged" && "text-muted line-through")}>“{d.previousText}”</p>}
                  {d.currentText && d.status !== "removed" && d.status !== "unchanged" && <p className="mt-0.5 text-plain">“{d.currentText}”</p>}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Score changes">
          <table className="w-full text-sm">
            <caption className="sr-only">Score of each check, before and after</caption>
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1 font-medium">Check</th>
                <th className="py-1 font-medium">v{p.version.versionNo}</th>
                <th className="py-1 font-medium">v{c.version.versionNo}</th>
              </tr>
            </thead>
            <tbody>
              {scoreDiffs.map((d) => (
                <tr key={d.checkType} className="border-t border-matte">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {CHECK_NO[d.checkType]} {CHECK_LABEL[d.checkType]}
                  </th>
                  <td className="py-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <BandBadge band={d.previousBand} isOverride={overridden(p, d.checkType)} /> <span className="tabular">{d.previousScore ?? "—"}</span>
                    </span>
                  </td>
                  <td className="py-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <BandBadge band={d.currentBand} isOverride={overridden(c, d.checkType)} /> <span className="tabular">{d.currentScore ?? "—"}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section title="Finding changes">
          {findingDiffs.length === 0 ? (
            <p className="text-muted">Neither version has findings.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {findingDiffs
                .slice()
                .sort((a, b) => ["new", "resolved", "unchanged"].indexOf(a.status) - ["new", "resolved", "unchanged"].indexOf(b.status))
                .map((d, i) => (
                  <li key={`${d.status}-${d.ruleCode}-${i}`} className="text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <DiffPill status={d.status} />
                      <span className="font-mono text-xs font-semibold">{d.ruleCode}</span>
                      <span className="text-muted">Check {CHECK_NO[d.checkType]}</span>
                    </div>
                    <p className="mt-0.5 text-plain text-ink-2">{d.summary}</p>
                  </li>
                ))}
            </ul>
          )}
        </Section>
      </div>
      <p className="mt-4 flex items-center gap-1 text-xs text-muted">
        <Pill tone="muted" icon={Layers} label="Client view" /> Switching mode, page or zoom does not call the server.
      </p>
    </div>
  );
}
