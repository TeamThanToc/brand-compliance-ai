// Owner: M4 (Ownership.md). The history slice of the data-access layer (UX-UI.md §6.6; FR-HIST-01 … 03).
// `historyHttp` calls the real routes (apps/api/src/modules/history/routes.ts). The prototype's
// in-browser fake server stays the default until the app runs with VITE_DATA_MODE=http; pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { mockClient } from "../../data/mock";
import { request } from "../../data/http";

export type HistoryApi = Pick<
  DataAccessClient,
  | "listVersionHistory"
  | "listCampaignActivity"
>;

export const historyHttp: HistoryApi = {
  listVersionHistory: (versionId) => request("GET", `/api/versions/${encodeURIComponent(versionId)}/history`),
  listCampaignActivity: (campaignId, filters = {}) =>
    request("GET", `/api/campaigns/${encodeURIComponent(campaignId)}/activity`, { query: filters }),
};

export const historyApi: HistoryApi = import.meta.env.VITE_DATA_MODE === "http" ? historyHttp : mockClient;
