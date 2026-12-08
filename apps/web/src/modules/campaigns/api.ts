// Owner: M5 (Ownership.md). The campaigns slice of the data-access layer (UX-UI.md §6.6; FR-CAMP-01 … 06, FR-AUTH-02, FR-ROLE-02).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { request } from "../../data/http";
import { mockClient } from "../../data/mock";

export type CampaignsApi = Pick<
  DataAccessClient,
  | "listCampaigns"
  | "createCampaign"
  | "getCampaignOverview"
  | "updateCampaign"
  | "listCampaignMembers"
  | "inviteMember"
  | "updateMemberRoles"
  | "listCampaignPacks"
  | "setCampaignPack"
  | "listAllowedMarks"
  | "createAllowedMark"
  | "endAllowedMark"
>;

export const campaignsApi: CampaignsApi = import.meta.env.VITE_DATA_MODE === "http" ? {
  ...mockClient,
  inviteMember: (campaignId, json) =>
    request("POST", "/api/campaigns/" + encodeURIComponent(campaignId) + "/invitations", { json }),
} : mockClient;
