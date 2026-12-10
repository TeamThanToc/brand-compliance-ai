import type {
  AllowedMark, Band, CampaignOverviewItem, CampaignProgressCounts, CampaignStatus, Channel, RulePackStatus, VersionStatus,
} from "@bcai/contracts";

export function canChangeCampaignStatus(from: CampaignStatus, to: CampaignStatus): boolean {
  return (from === "active" && to === "locked")
    || (from === "locked" && (to === "active" || to === "archived"));
}

const stageByStatus: Record<VersionStatus, keyof CampaignProgressCounts> = {
  draft: "preparing",
  discarded: "rejectedOrDiscarded",
  scoring: "scoring",
  scoring_failed: "scoring",
  in_review: "inReview",
  approved: "approved",
  rejected: "rejectedOrDiscarded",
  released: "released",
};

export interface CampaignFilters {
  status?: VersionStatus;
  channel?: Channel;
  band?: Band;
  search?: string;
}

export function summarizeCampaign(items: readonly CampaignOverviewItem[], filters: CampaignFilters = {}) {
  const counts: CampaignProgressCounts = {
    preparing: 0, scoring: 0, inReview: 0, approved: 0, released: 0, rejectedOrDiscarded: 0,
  };
  for (const item of items) {
    if (item.latestStatus) counts[stageByStatus[item.latestStatus]]++;
  }
  const search = filters.search?.trim().toLowerCase();
  const assets = items.filter((item) =>
    (!filters.status || item.latestStatus === filters.status)
    && (!filters.channel || item.channel === filters.channel)
    && (!filters.band || item.overallBand === filters.band)
    && (!search || item.name.toLowerCase().includes(search) || item.displayId.toLowerCase().includes(search)),
  );
  return { counts, assets };
}
