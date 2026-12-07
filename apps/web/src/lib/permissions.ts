// Owner: Leader (Ownership.md). The permission matrix of SRS.md §2.2 as the UI uses it, to show only
// permitted actions (FR-ROLE-03). The server decides; this only hides or disables controls. When
// packages/domain/src/roles (M5) exports the matrix, this file re-exports it.
import type { Role, SessionUser } from "@bcai/contracts";

export type Action =
  | "asset.create"
  | "version.upload"
  | "version.discard"
  | "version.retry"
  | "review.queue"
  | "review.decide"
  | "escalation.resolve"
  | "release"
  | "release.adminReject"
  | "export.download"
  | "campaign.manage"
  | "members.manage"
  | "campaign.create"
  | "rules.manage"
  | "users.resetLink"
  | "activity.view"
  | "overrides.view"
  | "ops.view";

const MATRIX: Record<Action, { roles: Role[]; orgAdmin: boolean }> = {
  "asset.create": { roles: ["maker"], orgAdmin: false },
  "version.upload": { roles: ["maker"], orgAdmin: false },
  "version.discard": { roles: ["maker", "admin"], orgAdmin: false },
  "version.retry": { roles: ["maker", "admin"], orgAdmin: false },
  "review.queue": { roles: ["checker"], orgAdmin: false },
  "review.decide": { roles: ["checker"], orgAdmin: false },
  "escalation.resolve": { roles: ["admin"], orgAdmin: false },
  release: { roles: ["admin"], orgAdmin: false },
  "release.adminReject": { roles: ["admin"], orgAdmin: false },
  "export.download": { roles: ["admin"], orgAdmin: true },
  "campaign.manage": { roles: ["admin"], orgAdmin: true },
  "members.manage": { roles: ["admin"], orgAdmin: true },
  "campaign.create": { roles: [], orgAdmin: true },
  "rules.manage": { roles: [], orgAdmin: true },
  "users.resetLink": { roles: [], orgAdmin: true },
  "activity.view": { roles: ["admin"], orgAdmin: true },
  "overrides.view": { roles: ["admin"], orgAdmin: true },
  "ops.view": { roles: [], orgAdmin: true },
};

export const isOrgAdmin = (s: SessionUser | null | undefined) => s?.user.orgRole === "org_admin";

export function rolesIn(s: SessionUser | null | undefined, campaignId: string): Role[] {
  return s?.campaignRoles[campaignId] ?? [];
}

/** May this person do the action in this campaign (or in any campaign when none is given)? */
export function can(s: SessionUser | null | undefined, action: Action, campaignId?: string): boolean {
  if (!s) return false;
  const rule = MATRIX[action];
  if (rule.orgAdmin && isOrgAdmin(s)) return true;
  const held = campaignId ? rolesIn(s, campaignId) : Object.values(s.campaignRoles).flat();
  return rule.roles.some((r) => held.includes(r));
}

export function hasRoleAnywhere(s: SessionUser | null | undefined, role: Role): boolean {
  return Object.values(s?.campaignRoles ?? {}).some((r) => r.includes(role));
}
