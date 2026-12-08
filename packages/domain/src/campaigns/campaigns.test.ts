import { expect, it } from "vitest";
import { canChangeCampaignStatus, summarizeCampaign } from "./index.js";
import type { AllowedMark, CampaignOverviewItem } from "@bcai/contracts";

it("FR-CAMP-02 requires a lock before archival and keeps archived campaigns final", () => {
  expect(canChangeCampaignStatus("active", "locked")).toBe(true);
  expect(canChangeCampaignStatus("locked", "active")).toBe(true);
  expect(canChangeCampaignStatus("locked", "archived")).toBe(true);
  expect(canChangeCampaignStatus("active", "archived")).toBe(false);
  expect(canChangeCampaignStatus("archived", "active")).toBe(false);
  expect(canChangeCampaignStatus("archived", "locked")).toBe(false);
});

it("summarizes stages before applying the asset filters", () => {
  const statuses = ["draft", "in_review", "approved", "released"] as const;
  const assets: CampaignOverviewItem[] = statuses.map((status, index) => ({
    assetId: String(index), displayId: `AS-${index}`, name: status, latestStatus: status,
    latestVersionId: `version-${index}`, latestVersionNo: 2,
    channel: "web", overallBand: null, preparerId: null, preparerName: null,
    lastChangedAt: "2026-12-07T20:00:00+08:00",
  }));
  const report = summarizeCampaign(assets, { status: "released" });
  expect(report.counts).toEqual({ preparing: 1, scoring: 0, inReview: 1, approved: 1, released: 1, rejectedOrDiscarded: 0 });
  expect(report.assets).toEqual([assets[3]]);
});
