// Owner: M4 (Ownership.md). SCR-17 Version history (FR-HIST-01, 02) and SCR-18 Campaign activity (FR-HIST-03).
// Denied and blocked rows come from the server only for Admins and org admins.
import type { AuditOutcome } from "@bcai/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { CampaignHeader } from "../../components/CampaignHeader";
import { HistoryTimeline } from "../../components/records";
import { Button, Card, Field, Input, LoadingBlock, Mono, PageHeader, Select } from "../../components/ui";
import { api } from "../../data/client";
import { EMPTY, OUTCOME_LABEL } from "../../lib/copy";
import { shortHash } from "../../lib/format";
import { can } from "../../lib/permissions";
import { activityQuery, EMPTY_ACTIVITY_FILTERS, type ActivityFilters } from "./filters";

export function VersionHistoryPage() {
  const { versionId = "" } = useParams();
  const me = useMe();
  const [newestFirst, setNewestFirst] = useState(true);
  const detail = useQuery({ queryKey: ["history", "detail", versionId], queryFn: () => api.getVersionDetail(versionId) });
  const q = useQuery({ queryKey: ["history", "version", versionId], queryFn: () => api.listVersionHistory(versionId) });
  if (q.isPending || detail.isPending) return <LoadingBlock rows={8} />;
  if (q.error || detail.error) return <QueryError error={q.error ?? detail.error} onRetry={() => void q.refetch()} />;
  const d = detail.data;
  const events = newestFirst ? [...q.data].reverse() : q.data;
  const seesDenied = can(me, "activity.view", d.campaign.id);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        crumbs={[
          { label: d.campaign.name, to: `/campaigns/${d.campaign.id}` },
          { label: d.asset.displayId, to: `/campaigns/${d.campaign.id}/assets/${d.asset.id}` },
          { label: `v${d.version.versionNo}`, to: `/campaigns/${d.campaign.id}/assets/${d.asset.id}/versions/${d.version.id}` },
          { label: "History" },
        ]}
        title={
          <>
            History — <span className="font-mono">{d.version.displayRef}</span>
          </>
        }
        meta={
          <>
            <Mono className="text-muted" title={d.version.sha256}>
              SHA-256 {shortHash(d.version.sha256)}
            </Mono>
            <span className="text-sm text-muted">Timezone: Singapore Time (SGT, UTC+8)</span>
          </>
        }
        actions={
          <Button size="sm" onClick={() => setNewestFirst((x) => !x)}>
            {newestFirst ? "Oldest first" : "Newest first"}
          </Button>
        }
      />
      {!seesDenied && <p className="mb-3 text-sm text-muted">Denied and blocked attempts are shown to Admins and org admins only.</p>}
      <Card>
        <HistoryTimeline events={events} printable onPrint={() => window.print()} empty={EMPTY.history} />
      </Card>
    </div>
  );
}

export function ActivityPage() {
  const { campaignId = "" } = useParams();
  const me = useMe();
  const [draft, setDraft] = useState<ActivityFilters>(EMPTY_ACTIVITY_FILTERS);
  const [applied, setApplied] = useState(draft);
  const [page, setPage] = useState(1);
  const overview = useQuery({ queryKey: ["campaigns", "overview", campaignId, {}], queryFn: () => api.getCampaignOverview(campaignId, {}) });
  // Actor choices: the campaign's members (bug report item 24). If the list fails, the filter offers "All" only.
  const members = useQuery({ queryKey: ["campaigns", "members", campaignId], queryFn: () => api.listCampaignMembers(campaignId), enabled: can(me, "activity.view", campaignId) });
  const filters = activityQuery(applied, page);
  const q = useQuery({ queryKey: ["history", "activity", campaignId, filters], queryFn: () => api.listCampaignActivity(campaignId, filters), placeholderData: (p) => p });
  if (!can(me, "activity.view", campaignId)) return <Navigate to="/403" replace />;
  if (q.isPending || overview.isPending) return <LoadingBlock rows={8} />;
  if (q.error || overview.error) return <QueryError error={q.error ?? overview.error} onRetry={() => void q.refetch()} />;
  const pages = Math.max(1, Math.ceil(q.data.total / q.data.pageSize));
  return (
    <div>
      <CampaignHeader campaign={overview.data.campaign} me={me} />
      <form
        className="mb-4 flex flex-wrap items-end gap-3"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(draft);
        }}
      >
        <Field label="Actor" htmlFor="a-actor">
          <Select id="a-actor" value={draft.actorId} onChange={(e) => setDraft({ ...draft, actorId: e.target.value })}>
            <option value="">All</option>
            {[...(members.data ?? [])]
              .sort((a, b) => a.displayName.localeCompare(b.displayName))
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Asset" htmlFor="a-asset">
          <Select id="a-asset" value={draft.assetId} onChange={(e) => setDraft({ ...draft, assetId: e.target.value })}>
            <option value="">All</option>
            {[...overview.data.assets]
              .sort((x, y) => x.displayId.localeCompare(y.displayId, undefined, { numeric: true }))
              .map((a) => (
                <option key={a.assetId} value={a.assetId}>
                  {a.displayId} · {a.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Action" htmlFor="a-action">
          <Input id="a-action" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })} placeholder="VERSION_APPROVED" />
        </Field>
        <Field label="Outcome" htmlFor="a-outcome">
          <Select id="a-outcome" value={draft.outcome} onChange={(e) => setDraft({ ...draft, outcome: e.target.value as AuditOutcome | "" })}>
            <option value="">All</option>
            {Object.entries(OUTCOME_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From" htmlFor="a-from">
          <Input id="a-from" type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        </Field>
        <Field label="To" htmlFor="a-to">
          <Input id="a-to" type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </Field>
        <Button type="submit" variant="primary">
          Apply
        </Button>
      </form>
      <Card>
        <HistoryTimeline events={q.data.items} empty={EMPTY.activity} />
      </Card>
      <nav aria-label="Pages" className="mt-3 flex items-center justify-between">
        <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
          Previous
        </Button>
        <span className="text-sm text-muted" aria-live="polite">
          Page {page} of {pages} · {q.data.total} events
        </span>
        <Button size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
          Next
        </Button>
      </nav>
    </div>
  );
}
