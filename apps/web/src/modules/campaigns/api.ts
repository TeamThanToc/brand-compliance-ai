// Owner: M5 (Ownership.md). The campaigns slice of the data-access layer (UX-UI.md §6.6; FR-CAMP-01 … 06, FR-AUTH-02, FR-ROLE-02).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { CampaignMember } from "@bcai/contracts";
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

const useHttp = import.meta.env.VITE_DATA_MODE === "http";
const path = (campaignId: string) => `/api/campaigns/${encodeURIComponent(campaignId)}`;

export const campaignsApi: CampaignsApi = useHttp ? {
  ...mockClient,
  listCampaignMembers: (id) => request("GET", `${path(id)}/members`),
  inviteMember: (id, json) => request("POST", `${path(id)}/invitations`, { json }),
  updateMemberRoles: async (id, userId, roles) => {
    // The original DataAccessClient returns a member with no roles after removal.
    const previous = roles.length === 0
      ? (await campaignsApi.listCampaignMembers(id)).find((member) => member.userId === userId)
      : undefined;
    const updated = await request<CampaignMember | null>("PUT", `${path(id)}/members/${encodeURIComponent(userId)}/roles`, {
      json: { roles },
    });
    if (updated) return updated;
    if (previous) return { ...previous, roles: [] };
    throw new Error("The member was removed from the campaign.");
  },
  listCampaigns: () => request("GET", "/api/campaigns"),
  createCampaign: (json) => request("POST", "/api/campaigns", { json }),
  getCampaignOverview: (id, filters) => request("GET", path(id), { query: { ...filters } }),
  updateCampaign: (id, json) => request("PATCH", path(id), { json }),
} : mockClient;

export const createCampaignAsset: DataAccessClient["createAsset"] = (id, json) =>
  useHttp ? request("POST", `${path(id)}/assets`, { json }) : mockClient.createAsset(id, json);
