// Owner: M4 (Ownership.md). Pure rules for reading history (FR-HIST-02, FR-HIST-03): who may read,
// who sees refused attempts, Singapore time and readable references. No I/O.
import type { AuditOutcome, OrgRole, Role } from "@bcai/contracts";

/** The reader: their org role and the roles they hold in the campaign the history belongs to. */
export interface HistoryReader {
  orgRole: OrgRole;
  campaignRoles: readonly Role[];
}

/** Campaign members and org admins read a campaign's history; anyone else gets NOT_FOUND. */
export const canReadCampaign = (r: HistoryReader): boolean => r.orgRole === "org_admin" || r.campaignRoles.length > 0;

/** Denied and blocked attempts are shown to Admins and org admins only (FR-HIST-02). */
export const seesRefusals = (r: HistoryReader): boolean => r.orgRole === "org_admin" || r.campaignRoles.includes("admin");

/** Campaign activity is for Admins and org admins (FR-HIST-03). */
export const canViewActivity = seesRefusals;

/** Keeps the rows the reader may see. */
export function visibleTo<T extends { outcome: AuditOutcome }>(reader: HistoryReader, events: readonly T[]): T[] {
  return seesRefusals(reader) ? [...events] : events.filter((e) => e.outcome === "ok");
}

const SGT_OFFSET_MS = 8 * 3600 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

/** `2026-12-01T02:00:00Z` → `2026-12-01 10:00:00 SGT` (UX-UI.md: times in Singapore time with the zone stated). */
export function toSgt(isoUtc: string): string {
  const ms = new Date(isoUtc).getTime();
  if (Number.isNaN(ms)) throw new RangeError(`Not a date: ${isoUtc}`);
  const d = new Date(ms + SGT_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} SGT`;
}

/** Readable reference of a row: `AS-101 v3` for a version, `AS-101` for an asset, else null. */
export function displayRefOf(assetDisplayId: string | null, versionNo: number | null): string | null {
  if (!assetDisplayId) return null;
  return versionNo === null ? assetDisplayId : `${assetDisplayId} v${versionNo}`;
}
