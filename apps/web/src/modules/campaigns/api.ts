// Owner: M5 (Ownership.md). The campaigns slice of the data-access layer (UX-UI.md §6.6; FR-CAMP-01 … 06, FR-AUTH-02, FR-ROLE-02).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { CampaignMember } from "@bcai/contracts";
import { ApiRequestError } from "../../data/errors";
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
    throw new ApiRequestError("NOT_FOUND", "This person was already removed from the campaign.");
  },
  listCampaigns: () => request("GET", "/api/campaigns"),
  createCampaign: (json) => request("POST", "/api/campaigns", { json }),
  getCampaignOverview: (id, filters) => request("GET", path(id), { query: { ...filters } }),
  updateCampaign: (id, json) => request("PATCH", path(id), { json }),
  listCampaignPacks: (id) => request("GET", `${path(id)}/packs`),
  setCampaignPack: (id, channel, packId) => request("PUT", `${path(id)}/packs/${encodeURIComponent(channel)}`, { json: { packId } }),
  listAllowedMarks: (id) => request("GET", `${path(id)}/marks`),
  createAllowedMark: uploadAllowedMark,
  endAllowedMark: (id, markId, validUntil) => request("PATCH", `${path(id)}/marks/${encodeURIComponent(markId)}`, { json: { validUntil } }),
} : { ...mockClient, createAllowedMark: uploadAllowedMark };

export const createCampaignAsset: DataAccessClient["createAsset"] = (id, json) =>
  useHttp ? request("POST", `${path(id)}/assets`, { json }) : mockClient.createAsset(id, json);

function uploadAllowedMark(
  id: string, { file, ...input }: Parameters<CampaignsApi["createAllowedMark"]>[1] & { file?: File },
): ReturnType<CampaignsApi["createAllowedMark"]> {
  if (!useHttp) return mockClient.createAllowedMark(id, input);
  if (!file) return Promise.reject(new ApiRequestError("VALIDATION_FAILED", "Choose the reference image."));
  const { fileName, mime, ...meta } = input;
  const body = new FormData();
  body.append("file", file, fileName);
  body.append("meta", JSON.stringify(meta));
  return request("POST", `${path(id)}/marks`, { body });
}
