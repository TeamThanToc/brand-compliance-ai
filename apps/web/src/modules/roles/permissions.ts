import type { SessionUser } from "@bcai/contracts";
import { canAct, type Action } from "../../../../../packages/domain/src/roles/index.js";

export function can(session: SessionUser | null | undefined, action: Action, campaignId?: string): boolean {
  if (!session) return false;
  const roles = campaignId ? session.campaignRoles[campaignId] ?? [] : Object.values(session.campaignRoles).flat();
  return canAct({ roles, orgRole: session.user.orgRole }, action);
}
