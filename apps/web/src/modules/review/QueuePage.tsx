// Owner: M3 (Ownership.md). SCR-12 Review queue (FR-REVIEW-01): in_review versions of the campaigns where
// the person is a Checker, never the ones they prepared, ordered by deadline, worst band, then age.
import type { Band, Channel, ReviewQueueItem } from "@bcai/contracts";
import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { Inbox } from "lucide-react";
import { useState } from "react";
import { Navigate } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { BandBadge, EscalatedChip } from "../../components/badges";
import { DataTable } from "../../components/DataTable";
import { Checkbox, EmptyState, Field, LoadingBlock, PageHeader, Select } from "../../components/ui";
import { backgroundRefresh } from "../../data/background-refresh";
import { api } from "../../data/client";
import { BAND_LABEL, CHANNEL_LABEL, EMPTY } from "../../lib/copy";
import { age, sgtDate } from "../../lib/format";
import { hasRoleAnywhere } from "../../lib/permissions";

const col = createColumnHelper<ReviewQueueItem>();
export const reviewHref = (i: Pick<ReviewQueueItem, "campaignId" | "assetId" | "versionId">) => `/campaigns/${i.campaignId}/assets/${i.assetId}/versions/${i.versionId}/review`;

const columns = [
  col.accessor("displayRef", {
    header: "Version",
    // DataTable already wraps the first cell in the row link (rowHref), so no nested <a> here.
    cell: (c) => <span className="font-mono text-xs font-semibold">{c.getValue()}</span>,
  }),
  col.accessor("assetName", { header: "Asset" }),
  col.accessor("campaignName", { header: "Campaign" }),
  col.accessor("channel", { header: "Ch" }),
  col.accessor("overallBand", { header: "Overall", cell: (c) => <BandBadge band={c.getValue()} /> }),
  col.accessor((r) => r.checkBands.logo, { id: "logo", header: "01", cell: (c) => <BandBadge band={c.getValue()} /> }),
  col.accessor((r) => r.checkBands.brand, { id: "brand", header: "02", cell: (c) => <BandBadge band={c.getValue()} /> }),
  col.accessor((r) => r.checkBands.mas, { id: "mas", header: "03", cell: (c) => <BandBadge band={c.getValue()} /> }),
  col.accessor("escalated", { header: "Flag", cell: (c) => (c.getValue() ? <EscalatedChip /> : null) }),
  col.accessor("reviewDeadline", { header: "Deadline", cell: (c) => <span className="tabular text-muted">{c.getValue() ? sgtDate(c.getValue()) : "—"}</span> }),
  col.accessor("inReviewSince", { header: "Age", cell: (c) => <span className="tabular text-muted">{age(c.getValue())}</span> }),
];

export function QueuePage() {
  const me = useMe();
  const [campaignId, setCampaignId] = useState("");
  const [channel, setChannel] = useState<Channel | "">("");
  const [band, setBand] = useState<Band | "">("");
  const [escalatedOnly, setEscalatedOnly] = useState(false);
  const filters = { campaignId: campaignId || undefined, channel: channel || undefined, band: band || undefined, escalatedOnly: escalatedOnly || undefined };
  const isChecker = hasRoleAnywhere(me, "checker");
  const q = useQuery({
    queryKey: ["review", "queue", filters],
    queryFn: () => api.listReviewQueue(filters),
    enabled: isChecker,
    placeholderData: (p) => p,
    ...backgroundRefresh,
  });
  const campaigns = useQuery({ queryKey: ["campaigns", "list"], queryFn: () => api.listCampaigns(), enabled: isChecker });

  if (!isChecker) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const checkerCampaigns = (campaigns.data ?? []).filter((c) => me.campaignRoles[c.id]?.includes("checker"));
  const filtered = Boolean(campaignId || channel || band || escalatedOnly);

  return (
    <div>
      <PageHeader eyebrow="Checker workspace" title={`Review queue (${q.data.length} waiting)`} subtitle="Versions you prepared are never listed here (separation of duties)." />
      <div className="mb-3 flex flex-wrap items-end gap-3" role="search">
        <Field label="Campaign" htmlFor="q-campaign">
          <Select id="q-campaign" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">All</option>
            {checkerCampaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Channel" htmlFor="q-channel">
          <Select id="q-channel" value={channel} onChange={(e) => setChannel(e.target.value as Channel | "")}>
            <option value="">All</option>
            {Object.keys(CHANNEL_LABEL).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Band" htmlFor="q-band">
          <Select id="q-band" value={band} onChange={(e) => setBand(e.target.value as Band | "")}>
            <option value="">All</option>
            {Object.entries(BAND_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox label="Escalated only" checked={escalatedOnly} onChange={(e) => setEscalatedOnly(e.target.checked)} className="mb-2" />
      </div>
      <DataTable
        data={q.data}
        columns={columns}
        caption="Versions waiting for review"
        rowHref={reviewHref}
        rowLabel={(i) => `Review ${i.displayRef} ${i.assetName}`}
        empty={<EmptyState icon={<Inbox className="size-8" aria-hidden />} title={filtered ? "Nothing matches these filters" : "Queue is empty"} body={filtered ? undefined : EMPTY.reviewQueue} />}
      />
    </div>
  );
}
