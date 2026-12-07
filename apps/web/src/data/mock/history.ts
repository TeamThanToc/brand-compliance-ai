// Owner: M4 (Ownership.md). Prototype stand-in for the history routes (FR-HIST-02, 03; SCR-17, SCR-18).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { call, isOrgAdmin, readVersion, requireCampaignRead, requireRole, requireUser, visibleEvents } from "./core";

export const historyMock: Pick<DataAccessClient, "listVersionHistory" | "listCampaignActivity"> = {
  listVersionHistory: (versionId) =>
    call((s) => {
      const u = requireUser(s);
      const { campaign } = readVersion(s, u, versionId);
      return visibleEvents(
        s,
        u,
        campaign.id,
        s.auditEvents.filter((e) => e.versionId === versionId),
      ).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
    }),

  listCampaignActivity: (campaignId, filters = {}) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignRead(s, u, campaignId);
      if (!isOrgAdmin(u)) requireRole(s, u, campaignId, ["admin"], "ACTIVITY_VIEW");
      const page = Math.max(1, filters.page ?? 1);
      const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 25));
      const q = filters.action?.trim().toUpperCase();
      const rows = s.auditEvents
        .filter((e) => e.campaignId === campaignId)
        .filter((e) => !filters.actorId || e.actorId === filters.actorId)
        .filter((e) => !q || e.action.includes(q))
        .filter((e) => !filters.outcome || e.outcome === filters.outcome)
        .filter((e) => !filters.assetId || e.assetId === filters.assetId)
        .filter((e) => !filters.from || e.at >= filters.from)
        .filter((e) => !filters.to || e.at <= filters.to)
        .sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
      return { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize };
    }),
};
