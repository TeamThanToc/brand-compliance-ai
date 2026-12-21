// Owner: M4 (Ownership.md). SCR-18 filters → the listCampaignActivity query (FR-HIST-03: actor, action,
// outcome, asset, date range). Dates are whole days in Singapore Time; empty filters are left out.
import type { AuditOutcome } from "@bcai/contracts";
import { endOfSgtDay, startOfSgtDay } from "../../lib/format";

export interface ActivityFilters {
  actorId: string;
  action: string;
  outcome: AuditOutcome | "";
  assetId: string;
  from: string;
  to: string;
}

export const EMPTY_ACTIVITY_FILTERS: ActivityFilters = { actorId: "", action: "", outcome: "", assetId: "", from: "", to: "" };

export const ACTIVITY_PAGE_SIZE = 25;

export function activityQuery(f: ActivityFilters, page: number) {
  const q = {
    actorId: f.actorId || undefined,
    action: f.action.trim() || undefined,
    outcome: f.outcome || undefined,
    assetId: f.assetId || undefined,
    from: f.from ? startOfSgtDay(f.from) : undefined,
    to: f.to ? endOfSgtDay(f.to) : undefined,
    page,
    pageSize: ACTIVITY_PAGE_SIZE,
  };
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined)) as Partial<typeof q> & { page: number; pageSize: number };
}
