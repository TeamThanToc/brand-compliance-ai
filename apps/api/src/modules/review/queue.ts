import type { Band, Channel, ReviewQueueItem, VersionStatus } from "@bcai/contracts";

/** The queue reader supplies candidates from campaigns where the signed-in user is a Checker. */
export type QueueCandidate = Omit<ReviewQueueItem, "overallBand"> & {
  preparedBy: string;
  status: VersionStatus;
};

type QueueFilters = {
  campaignId?: string;
  channel?: Channel;
  band?: Band;
  escalatedOnly?: boolean;
};

const BAND_ORDER: Record<Band, number> = { fail: 0, review: 1, pass: 2, na: 3 };

function worstBand(bands: ReviewQueueItem["checkBands"]): Band {
  return Object.values(bands).reduce<Band>((worst, band) => (BAND_ORDER[band] < BAND_ORDER[worst] ? band : worst), "na");
}

function compareDeadline(a: string | null, b: string | null): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return Date.parse(a) - Date.parse(b);
}

export function listQueue(candidates: readonly QueueCandidate[], userId: string, filters: QueueFilters): ReviewQueueItem[] {
  return candidates
    .filter((item) => item.status === "in_review" && item.preparedBy !== userId)
    .filter((item) => !filters.campaignId || item.campaignId === filters.campaignId)
    .filter((item) => !filters.channel || item.channel === filters.channel)
    .filter((item) => !filters.escalatedOnly || item.escalated)
    .map(({ status: _status, preparedBy: _preparedBy, ...item }) => ({
      ...item,
      overallBand: worstBand(item.checkBands),
    }))
    .filter((item) => !filters.band || item.overallBand === filters.band)
    .sort((a, b) =>
      compareDeadline(a.reviewDeadline, b.reviewDeadline)
      || BAND_ORDER[a.overallBand] - BAND_ORDER[b.overallBand]
      || Date.parse(a.inReviewSince) - Date.parse(b.inReviewSince)
      || a.versionId.localeCompare(b.versionId),
    );
}
