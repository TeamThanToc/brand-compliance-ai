import { NeraCheck, useNeraCheck } from "../../components/NeraCheck";
// Owner: M2 (Ownership.md). SCR-10 Version detail & scoring results (FR-ASSET-06, FR-SCORE-01 … 14):
// live scoring progress (2 → 4 → 8 → 15 s), each check's explained score with its gates, evidence boxes
// on the artwork, Retry for failed checks, and the frozen record and claims.
import { StoredFileLink, claimSourcePath } from "../../components/StoredFileLink";
import type { CheckRun, CheckType, Decision, VersionDetailResponse } from "@bcai/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Download, GitCompare, History, Pencil, Rocket, ScanSearch } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { nextProgressPollMs, settlementKey } from "./polling";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { ArtworkViewer } from "../../components/ArtworkViewer";
import { BandBadge, EscalatedChip, VersionStatusBadge } from "../../components/badges";
import { ErrorBanner, useToast } from "../../components/feedback";
import { DecisionList, HistoryTimeline } from "../../components/records";
import { CheckResultPanel, FindingCard, ScoringProgressPanel } from "../../components/scoring";
import { Button, Card, LinkButton, LoadingBlock, Meta, Mono, Notice, PageHeader } from "../../components/ui";
import { api } from "../../data/client";
import { downloadVersionFile, useVersionFile } from "../../data/files";
import { useInvalidate } from "../../data/invalidate";
import { CHECK_ORDER, DISABLED, INTENT_LABEL, NOTICES } from "../../lib/copy";
import { highlightsOf, latestFindings, ruleTitleOf } from "../../lib/evidence";
import { bytes, sgtDate, sgtDateTime, shortHash } from "../../lib/format";
import { can } from "../../lib/permissions";
import { latestResults, naConfirmed } from "../../lib/review-rules";

const base = (d: VersionDetailResponse) => `/campaigns/${d.campaign.id}/assets/${d.asset.id}/versions/${d.version.id}`;

/** The newest round of each check. */
function latestRuns(runs: CheckRun[]): CheckRun[] {
  const out = new Map<CheckType, CheckRun>();
  for (const r of runs) {
    const cur = out.get(r.checkType);
    if (!cur || r.round > cur.round) out.set(r.checkType, r);
  }
  return CHECK_ORDER.map((ct) => out.get(ct)).filter((r): r is CheckRun => Boolean(r));
}

function lastOverride(decisions: Decision[], ct: CheckType): Decision | undefined {
  return decisions.filter((d) => d.kind === "override" && d.checkType === ct).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

function VersionView({ d }: { d: VersionDetailResponse }) {
  const me = useMe();
  const toast = useToast();
  const invalidate = useInvalidate();
  const { campaign, asset, version: v } = d;
  const file = useVersionFile(v.id);
  const visual = useNeraCheck(d.packs,v,file.data?.url,d.claims.length);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  const qc = useQueryClient();
  const scoring = v.status === "scoring";
  const progress = useQuery({
    queryKey: ["scoring", "progress", v.id],
    queryFn: () => api.getScoringProgress(v.id),
    enabled: scoring,
    refetchInterval: (q) => nextProgressPollMs({ scoring, status: q.state.status, data: q.state.data }),
    // Intervals pause in a hidden tab: read again as soon as the person comes back, so it never stays "Running".
    refetchOnWindowFocus: true,
  });
  // Polling stops once every run has settled; key by round statusChangedAt so Retry reloads cleanly (FR-SCORE-13).
  const settled = useRef<string | null>(null);
  const polledStatus = progress.data?.versionStatus;
  useEffect(() => {
    const key = settlementKey(v.status, v.statusChangedAt, polledStatus);
    if (key && settled.current !== key) {
      settled.current = key;
      void invalidate();
    }
  }, [polledStatus, v.status, v.statusChangedAt, invalidate]);

  const history = useQuery({ queryKey: ["history", "version", v.id], queryFn: () => api.listVersionHistory(v.id) });
  const packs = useQuery({ queryKey: ["rules", "packs"], queryFn: () => api.listRulePacks(), staleTime: 60_000, enabled: !d.packs });
  const names = useMemo(() => new Map((history.data ?? []).map((e) => [e.actorId, e.actorName])), [history.data]);

  const retry = useMutation({
    mutationFn: () => api.retryScoring(v.id),
    onSuccess: async (rv) => {
      settled.current = null;
      qc.removeQueries({ queryKey: ["scoring", "progress", v.id] });
      await invalidate();
      toast(`Retry started for ${rv.displayRef}. Only the failed checks run again.`, "info");
    },
  });

  const roles = me.campaignRoles[campaign.id] ?? [];
  const isPreparer = v.preparedBy === me.user.id;
  const retryReason = !d.isLatest
    ? DISABLED.newerVersion
    : !(isPreparer || roles.includes("admin"))
      ? "Only the preparer or a campaign Admin can retry"
      : campaign.status !== "active"
        ? DISABLED.campaignLocked
        : null;
  const canReview = v.status === "in_review" && can(me, "review.decide", campaign.id) && !isPreparer && d.isLatest;
  const runs = scoring && progress.data ? progress.data.runs : latestRuns(d.runs);
  const results = latestResults(d);
  const items = latestFindings(d);
  const highlights = highlightsOf(items);
  const packIds = [...new Set(runs.map((r) => r.packId))];
  // The detail names every pack its runs used, revoked ones included (bug report item 12); the pack list is
  // only a fallback for an API without `packs`.
  const packRefs = packIds.map((id) => {
    const p = d.packs?.find((x) => x.id === id) ?? packs.data?.find((x) => x.id === id);
    return p ? `${p.code}@${p.version}${p.status === "revoked" ? " (revoked)" : ""}` : id;
  });
  const showProgress = v.status === "scoring" || v.status === "scoring_failed" || runs.some((r) => r.round > 1);
  const rejection = d.decisions.find((x) => x.kind === "reject");
  const printScope = (v.channel === "print" || v.channel === "event") && !results.mas?.scopeNote;

  const select = (findingId: string) => {
    const f = items.find((i) => i.finding.id === findingId)?.finding;
    if (f && f.page !== page) setPage(f.page);
    setSelected(findingId);
  };

  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Home", to: "/" },
          { label: campaign.name, to: `/campaigns/${campaign.id}` },
          { label: asset.displayId, to: `/campaigns/${campaign.id}/assets/${asset.id}` },
          { label: `v${v.versionNo}` },
        ]}
        title={
          <>
            <span className="font-mono">{v.displayRef}</span> {asset.name}
          </>
        }
        meta={
          <>
            <VersionStatusBadge status={v.status} isSuperseded={d.isSuperseded} size="md" />
            {v.escalated && <EscalatedChip size="md" />}
            <span className="text-sm text-muted">Channel: {v.channel ?? "—"}</span>
            <span className="text-sm text-muted">Intent: {v.intent ? INTENT_LABEL[v.intent] : "—"}</span>
            <span className="text-sm text-muted">Prepared by {d.preparerName}</span>
            {!d.isLatest && v.status !== "discarded" && <span className="text-sm text-review-text">{DISABLED.newerVersion}</span>}
          </>
        }
        actions={
          <>
            {v.status === "released" && d.releaseId && can(me, "export.download", campaign.id) && (
              <LinkButton variant="primary" to={`/releases/${d.releaseId}`} icon={<Rocket className="size-4" aria-hidden />}>
                View release
              </LinkButton>
            )}
            {canReview && (
              <LinkButton variant="primary" to={`${base(d)}/review`} icon={<ScanSearch className="size-4" aria-hidden />}>
                Open review
              </LinkButton>
            )}
            {v.status === "draft" && isPreparer && (
              <LinkButton variant="primary" to={`${base(d)}/draft`} icon={<Pencil className="size-4" aria-hidden />}>
                Edit draft
              </LinkButton>
            )}
            {v.versionNo > 1 && (
              <LinkButton to={`${base(d)}/compare`} icon={<GitCompare className="size-4" aria-hidden />}>
                Compare with v{v.versionNo - 1}
              </LinkButton>
            )}
            <LinkButton to={`${base(d)}/history`} icon={<History className="size-4" aria-hidden />}>
              History
            </LinkButton>
            <Button
              icon={<Download className="size-4" aria-hidden />}
              loading={downloading}
              onClick={() => {
                setDownloading(true);
                setDownloadError(null);
                downloadVersionFile(v.id, v.fileName)
                  .catch(setDownloadError)
                  .finally(() => setDownloading(false));
              }}
            >
              Download file
            </Button>
          </>
        }
      />

      {downloadError ? <ErrorBanner error={downloadError} onDismiss={() => setDownloadError(null)} className="mb-4" /> : null}
      {v.status === "draft" && (
        <Notice tone="info" className="mb-4" title="This version is still a draft">
          {isPreparer ? "Finish the submission record and submit it for AI scoring." : `${d.preparerName} has not submitted it yet. Scoring starts after Submit.`}
        </Notice>
      )}
      {v.status === "discarded" && (
        <Notice tone="na" className="mb-4" title="Draft discarded">
          This draft was discarded and kept in the version history. Upload a new version to continue.
        </Notice>
      )}
      {rejection && (v.status === "rejected" || v.status === "approved") && (
        <Notice tone="fail" className="mb-4" title={`Rejected (${rejection.displayId})`}>
          <span className="text-plain">{rejection.comment}</span>
        </Notice>
      )}

      <NeraCheck check={visual} bands={d.effectiveBands}  />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="min-w-0">
          <div className="lg:sticky lg:top-20">
            <ArtworkViewer
              fileUrl={file.data?.url ?? null}
              mime={v.mime}
              pageCount={v.pageCount}
              currentPage={page}
              zoom={zoom}
              highlights={highlights}
              selectedFindingId={selected}
              onPageChange={setPage}
              onZoomChange={setZoom}
              onSelectFinding={select}
              height="min(68vh, 760px)"
              label={`${v.displayRef} artwork`}
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {showProgress && (
            <>
              <ScoringProgressPanel
                runs={runs}
                versionStatus={progress.data?.versionStatus ?? v.status}
                nextRefreshSeconds={progress.data?.recommendedNextPollSeconds ?? null}
                canRetry={!retryReason}
                retryReason={retryReason}
                onRetry={() => retry.mutate()}
                retrying={retry.isPending}
              />
              {retry.error && <ErrorBanner error={retry.error} onDismiss={() => retry.reset()} />}
            </>
          )}

          {v.status !== "draft" && v.status !== "discarded" && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
              <span className="text-sm text-muted">Overall</span>
              <BandBadge band={d.effectiveBands.overall} size="md" />
              <span className="text-sm text-muted">Rule pack</span>
              {packRefs.map((r) => (
                <Mono key={r} className="text-ink-2">
                  {r}
                </Mono>
              ))}
              {v.submittedAt && <span className="ml-auto text-xs text-muted">Submitted {sgtDateTime(v.submittedAt, false)}</span>}
            </div>
          )}

          {v.status !== "draft" &&
            v.status !== "discarded" &&
            CHECK_ORDER.map((ct) => {
              const run = runs.find((r) => r.checkType === ct);
              const findings = items.filter((i) => i.checkType === ct);
              return (
                <CheckResultPanel key={ct} checkType={ct} run={run} result={results[ct]} effectiveBand={d.effectiveBands[ct]} override={lastOverride(d.decisions, ct)} naConfirmed={naConfirmed(d, ct)}>
                  {ct === "mas" && printScope && results.mas && <p className="text-xs text-muted italic">{NOTICES.fsgScope}</p>}
                  {findings.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <p className="text-xs font-semibold tracking-wide text-faint uppercase">Findings ({findings.length})</p>
                      {findings.map(({ finding: f, checkType }) => (
                        <FindingCard key={f.id} id={`finding-${f.id}`} finding={f} ruleCode={f.ruleCode ?? "—"} ruleTitle={ruleTitleOf(f, checkType)} isSelected={selected === f.id} onSelect={select} />
                      ))}
                    </div>
                  )}
                </CheckResultPanel>
              );
            })}

          {d.decisions.length > 0 && (
            <Card title="Decisions">
              <DecisionList decisions={d.decisions} nameOf={(id) => names.get(id)} />
            </Card>
          )}

          <Card title={v.status === "draft" ? "Submission record (draft)" : "Submission record (frozen at Submit)"}>
            <Meta
              items={[
                { label: "Market", value: v.market },
                { label: "Channel", value: v.channel ?? "—" },
                { label: "Intent", value: v.intent ? INTENT_LABEL[v.intent] : "—" },
                { label: "Landing link", value: v.landingUrl ? <span className="break-all">{v.landingUrl}</span> : "—" },
                { label: "Caption", value: v.caption ? <span className="text-plain">{v.caption}</span> : "—" },
                {
                  label: "File",
                  value: (
                    <span className="break-all">
                      {v.fileName} · {bytes(v.sizeBytes)} ·{" "}
                      <Mono title={v.sha256} className="text-muted">
                        {shortHash(v.sha256)}
                      </Mono>
                    </span>
                  ),
                },
              ]}
            />
            <h4 className="mt-4 mb-2 flex items-center gap-1.5 text-sm font-semibold">
              <ClipboardList className="size-4" aria-hidden /> Claims ({d.claims.length})
            </h4>
            {d.claims.length === 0 ? (
              <p className="text-sm text-muted">No claims were registered.</p>
            ) : (
              <ul className="flex flex-col gap-1.5 text-sm">
                {d.claims.map((c) => (
                  <li key={c.id}>
                    <span className="font-mono text-xs font-semibold">{c.displayId}</span> <span className="text-plain">“{c.text}”</span>
                    <span className="text-xs text-muted">
                      {" "}
                      · {c.sourceRef}
                      {c.limits ? ` · ${c.limits}` : ""}
                      {c.validUntil ? ` · valid until ${sgtDate(c.validUntil)}` : ""}
                      {c.sourceFileName && (
                        <>
                          {" · "}
                          <StoredFileLink href={claimSourcePath(d.version.id, c.id)} name={c.sourceFileName} />
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title="Recent history"
            actions={
              <Link to={`${base(d)}/history`} className="text-sm">
                Full history
              </Link>
            }
          >
            <HistoryTimeline events={d.historyPreview} />
          </Card>
        </div>
      </div>
    </div>
  );
}

export function VersionPage() {
  const { versionId = "" } = useParams();
  const q = useQuery({ queryKey: ["scoring", "version", versionId], queryFn: () => api.getVersionDetail(versionId) });
  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  return <VersionView key={q.data.version.id} d={q.data} />;
}
