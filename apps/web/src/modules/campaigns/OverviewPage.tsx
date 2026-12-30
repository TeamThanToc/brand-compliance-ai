// Owner: M5 (Ownership.md). SCR-05 Campaign overview (FR-CAMP-05, FR-CAMP-06): stage counts of each
// asset's latest version, the asset table with filters, and New asset for Makers.
import type { Band, CampaignOverviewItem, Channel, VersionStatus } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { Package, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { BandBadge, VersionStatusBadge } from "../../components/badges";
import { CampaignHeader } from "../../components/CampaignHeader";
import { DataTable } from "../../components/DataTable";
import { ErrorBanner, Modal, useToast } from "../../components/feedback";
import { Blocked, Button, EmptyState, Field, Input, LoadingBlock, Select } from "../../components/ui";
import { api } from "../../data/client";
import { useInvalidate } from "../../data/invalidate";
import { BAND_LABEL, CHANNEL_LABEL, DISABLED, EMPTY, VERSION_STATUS_LABEL } from "../../lib/copy";
import { age } from "../../lib/format";
import { preloadPdfjs } from "../../lib/pdf";
import { can } from "../roles/permissions";
import { createCampaignAsset } from "./api";

const col = createColumnHelper<CampaignOverviewItem>();

const columns = [
  col.accessor("displayId", { header: "Asset", cell: (c) => <span className="font-mono text-xs font-semibold">{c.getValue()}</span> }),
  col.accessor("name", { header: "Name", cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor("latestVersionNo", { header: "Latest", cell: (c) => (c.getValue() ? <span className="tabular">v{c.getValue()}</span> : "—") }),
  col.accessor("latestStatus", { header: "Status", cell: (c) => <VersionStatusBadge status={c.getValue()} /> }),
  col.accessor("channel", { header: "Channel", cell: (c) => c.getValue() ?? "—" }),
  col.accessor("overallBand", { header: "Overall", cell: (c) => <BandBadge band={c.getValue()} /> }),
  col.accessor("preparerName", { header: "Preparer", cell: (c) => c.getValue() ?? "—" }),
  col.accessor("lastChangedAt", { header: "Last change", cell: (c) => <span className="text-muted tabular">{age(c.getValue())} ago</span> }),
];

const STAGES: { key: keyof import("@bcai/contracts").CampaignProgressCounts; label: string }[] = [
  { key: "preparing", label: "Draft" },
  { key: "scoring", label: "Scoring" },
  { key: "inReview", label: "In review" },
  { key: "approved", label: "Approved" },
  { key: "released", label: "Released" },
  { key: "rejectedOrDiscarded", label: "Rejected / discarded" },
];

export function CampaignOverviewPage() {
  const { campaignId = "" } = useParams();
  // Most visits go on to an artwork: start loading pdf.js now (bug report item 3).
  useEffect(() => preloadPdfjs(), []);
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidate();
  const [status, setStatus] = useState<VersionStatus | "">("");
  const [channel, setChannel] = useState<Channel | "">("");
  const [band, setBand] = useState<Band | "">("");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const filters = { status: status || undefined, channel: channel || undefined, band: band || undefined, search: search || undefined };
  const q = useQuery({
    queryKey: ["campaigns", "overview", campaignId, filters],
    queryFn: () => api.getCampaignOverview(campaignId, filters),
    placeholderData: (previous) => previous?.campaign.id === campaignId ? previous : undefined,
  });
  // One key per dialog and name: trying again after a lost answer finds the asset instead of making another.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const requestKey = useMemo(() => crypto.randomUUID(), [creating, name]);
  const create = useMutation({
    mutationFn: () => createCampaignAsset(campaignId, { name, requestKey }),
    onSuccess: async (a) => {
      await invalidate(["campaigns"]);
      toast(`${a.displayId} created. Upload v1 next.`);
      setCreating(false);
      void navigate(`/campaigns/${a.campaignId}/assets/${a.id}`);
    },
  });

  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const { campaign, counts, assets } = q.data;
  const isMaker = can(me, "asset.create", campaignId);
  // Past the end date the API refuses new assets and uploads (CAMPAIGN_INACTIVE), so the button says why first.
  const ended = Date.parse(campaign.endsAt) <= Date.now();
  const blocked =
    campaign.status === "locked" ? DISABLED.campaignLocked : campaign.status === "archived" ? DISABLED.campaignArchived : ended ? DISABLED.campaignEnded : null;
  const filtered = Boolean(status || channel || band || search);

  return (
    <div>
      <CampaignHeader
        campaign={campaign}
        me={me}
        actions={
          isMaker && (
            <Blocked reason={blocked}>
              <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} disabled={Boolean(blocked)} onClick={() => setCreating(true)}>
                New asset
              </Button>
            </Blocked>
          )
        }
      />

      <section aria-label="Stage counts (latest version per asset)" className="mb-5">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {STAGES.map((s) => (
            <div key={s.key} className="rounded-lg border border-line bg-surface px-3 py-2">
              <dt className="text-xs text-muted">{s.label}</dt>
              <dd className="text-display tabular">{counts[s.key]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mb-3 flex flex-wrap items-end gap-3" role="search">
        <Field label="Status" htmlFor="f-status">
          <Select id="f-status" value={status} onChange={(e) => setStatus(e.target.value as VersionStatus | "")}>
            <option value="">All</option>
            {Object.entries(VERSION_STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Channel" htmlFor="f-channel">
          <Select id="f-channel" value={channel} onChange={(e) => setChannel(e.target.value as Channel | "")}>
            <option value="">All</option>
            {Object.keys(CHANNEL_LABEL).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Overall" htmlFor="f-band">
          <Select id="f-band" value={band} onChange={(e) => setBand(e.target.value as Band | "")}>
            <option value="">All</option>
            {Object.entries(BAND_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Search" htmlFor="f-search">
          <Input id="f-search" type="search" placeholder="AS-101 or name" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
      </div>

      <DataTable
        data={assets}
        columns={columns}
        caption="Assets of this campaign"
        rowHref={(a) => `/campaigns/${campaignId}/assets/${a.assetId}`}
        rowLabel={(a) => `${a.displayId} ${a.name}`}
        empty={<EmptyState icon={<Package className="size-8" aria-hidden />} title={filtered ? EMPTY.assetsFiltered : "No assets yet"} body={filtered ? undefined : EMPTY.assets} />}
      />

      <Modal
        open={creating}
        onOpenChange={setCreating}
        title="New asset"
        description="An asset groups the versions of one piece of artwork. It gets a readable id (AS-…)."
        footer={
          <>
            <Button onClick={() => setCreating(false)}>Cancel</Button>
            <Button variant="primary" loading={create.isPending} disabled={!name.trim()} onClick={() => create.mutate()}>
              Create asset
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // Enter pressed twice must not create two assets.
            if (name.trim() && !create.isPending) create.mutate();
          }}
          className="flex flex-col gap-3"
        >
          {create.error && <ErrorBanner error={create.error} />}
          <Field label="Asset name" htmlFor="asset-name" required>
            <Input id="asset-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Standee Orchard Road" />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
