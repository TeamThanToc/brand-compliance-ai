import { comparisonPredecessor } from "../../../../../packages/domain/src/assets/compare";
// Owner: M1 (Ownership.md). SCR-07 Asset detail & version list (FR-ASSET-01, FR-ASSET-08): every version
// newest first, Superseded approvals marked, and the one-version-in-flight rule (AC-ASSET-08.1).
import type { SessionUser, VersionSummary } from "@bcai/contracts";
import { useQuery } from "@tanstack/react-query";
import { FileUp, GitCompare, History, Info, Layers } from "lucide-react";
import { Link, useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { BandBadge, EscalatedChip, Pill, VersionStatusBadge } from "../../components/badges";
import { EmptyState, LinkButton, LoadingBlock, Notice, PageHeader } from "../../components/ui";
import { api } from "../../data/client";
import { API_ERROR_MESSAGES, VERSION_STATUS_LABEL } from "../../lib/copy";
import { bytes, sgtDateTime } from "../../lib/format";
import { can } from "../../lib/permissions";

export const assetUrl = (campaignId: string, assetId: string) => `/campaigns/${campaignId}/assets/${assetId}`;
export const versionPath = (campaignId: string, assetId: string, versionId: string) => `${assetUrl(campaignId, assetId)}/versions/${versionId}`;

/** Where "View version" goes: the draft for its preparer or a campaign Admin. */
export function viewHref(campaignId: string, assetId: string, v: VersionSummary["version"], me: SessionUser) {
  const base = versionPath(campaignId, assetId, v.id);
  const canOpenDraft = v.preparedBy === me.user.id || (me.campaignRoles[campaignId] ?? []).includes("admin");
  return v.status === "draft" && canOpenDraft ? `${base}/draft` : base;
}

function VersionListRow({ summary, campaignId, me, previousNo }: { summary: VersionSummary; campaignId: string; me: SessionUser; previousNo: number | undefined }) {
  const v = summary.version;
  const name = `${v.displayRef.split(" ")[0]} version ${v.versionNo}, ${VERSION_STATUS_LABEL[v.status]}${summary.isSuperseded ? ", Superseded" : ""}${summary.isLatest ? ", Latest" : ""}`;
  return (
    <li className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-h3">
            <span className="tabular">v{v.versionNo}</span>
            {summary.isLatest && <Pill tone="info" icon={Layers} label="Latest" />}
            <VersionStatusBadge status={v.status} isSuperseded={summary.isSuperseded} />
            {v.escalated && <EscalatedChip />}
            <span className="text-sm font-normal text-muted">Overall</span>
            <BandBadge band={v.overallBand} />
          </h2>
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
            <span>Prepared by {summary.preparerName}</span>
            <span>Uploaded {sgtDateTime(v.createdAt, false)}</span>
            {v.submittedAt && <span>Submitted {sgtDateTime(v.submittedAt, false)}</span>}
            <span>{v.channel ?? "no channel yet"}</span>
            <span className="break-all">
              {v.fileName} · {bytes(v.sizeBytes)} · {v.pageCount} {v.pageCount === 1 ? "page" : "pages"}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 md:justify-end">
          <LinkButton size="sm" variant="primary" to={viewHref(campaignId, v.assetId, v, me)} aria-label={`View ${name}`}>
            {v.status === "draft" && v.preparedBy === me.user.id ? "Edit draft" : "View version"}
          </LinkButton>
          {previousNo !== undefined && (
            <LinkButton size="sm" to={`${versionPath(campaignId, v.assetId, v.id)}/compare`} icon={<GitCompare className="size-4" aria-hidden />}>
              Compare with v{previousNo}
            </LinkButton>
          )}
          <LinkButton size="sm" variant="ghost" to={`${versionPath(campaignId, v.assetId, v.id)}/history`} icon={<History className="size-4" aria-hidden />}>
            History
          </LinkButton>
        </div>
      </div>
    </li>
  );
}

export function AssetPage() {
  const { campaignId = "", assetId = "" } = useParams();
  const me = useMe();
  const q = useQuery({ queryKey: ["assets", "asset", assetId], queryFn: () => api.getAssetWithVersions(campaignId, assetId) });

  if (q.isPending) return <LoadingBlock rows={6} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const { asset, campaign, versions, canCreateNewVersion, newVersionBlockedReason } = q.data;
  const isMaker = can(me, "version.upload", campaignId);
  const uploadTo = `${assetUrl(campaignId, assetId)}/upload`;
  const next = asset.versionCounter + 1;
  const records = versions.map(({ version }) => version);

  return (
    <div>
      <PageHeader
        crumbs={[{ label: "Home", to: "/" }, { label: campaign.name, to: `/campaigns/${campaignId}` }, { label: asset.displayId }]}
        title={
          <>
            <span className="font-mono">{asset.displayId}</span> {asset.name}
          </>
        }
        subtitle={`${versions.length} ${versions.length === 1 ? "version" : "versions"} · created ${sgtDateTime(asset.createdAt, false)}`}
        actions={
          isMaker &&
          canCreateNewVersion &&
          versions.length > 0 && (
            <LinkButton variant="primary" to={uploadTo} icon={<FileUp className="size-4" aria-hidden />}>
              Upload new version
            </LinkButton>
          )
        }
      />

      {campaign.status !== "active" && (
        <Notice tone="review" className="mb-4" title={campaign.status === "locked" ? "Campaign is locked" : "Campaign is archived"}>
          {API_ERROR_MESSAGES.CAMPAIGN_INACTIVE}
        </Notice>
      )}
      {isMaker && !canCreateNewVersion && newVersionBlockedReason && campaign.status === "active" && (
        <Notice tone="info" icon={<Info className="size-5" aria-hidden />} className="mb-4" title="New upload is off for now">
          {newVersionBlockedReason} Only one version of an asset can be in draft, scoring or review at a time.
        </Notice>
      )}

      {versions.length === 0 ? (
        <EmptyState
          icon={<FileUp className="size-8" aria-hidden />}
          title="No versions uploaded yet"
          body={isMaker ? "Upload v1 to start the submission record." : "A Maker of this campaign uploads v1."}
          action={
            isMaker &&
            canCreateNewVersion && (
              <LinkButton variant="primary" to={uploadTo} icon={<FileUp className="size-4" aria-hidden />}>
                Upload v{next}
              </LinkButton>
            )
          }
        />
      ) : (
        <ol className="flex flex-col gap-3" aria-label="Versions, newest first">
          {versions.map((s) => (
            <VersionListRow key={s.version.id} summary={s} campaignId={campaignId} me={me}
              previousNo={comparisonPredecessor(records, s.version.versionNo)?.versionNo} />
          ))}
        </ol>
      )}
      <p className="mt-4 text-sm text-muted">
        <Link to={`/campaigns/${campaignId}`}>Back to {campaign.name}</Link>
      </p>
    </div>
  );
}
