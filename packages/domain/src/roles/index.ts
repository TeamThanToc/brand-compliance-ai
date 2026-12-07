import type { DecisionKind, OrgRole, Role, VersionStatus } from "@bcai/contracts";

const member = ["maker", "checker", "admin"] as const;
const maker = ["maker"] as const;
const checker = ["checker"] as const;
const admin = ["admin"] as const;
const makerOrAdmin = ["maker", "admin"] as const;

interface Permission {
  roles: readonly Role[];
  orgAdmin?: boolean;
  global?: boolean;
  preparer?: "required" | "unlessAdmin" | "excluded";
}

const matrix = {
  "campaign.read": { roles: member, orgAdmin: true },
  "asset.create": { roles: maker },
  "version.upload": { roles: maker },
  "version.edit": { roles: maker, preparer: "required" },
  "version.submit": { roles: maker, preparer: "required" },
  "version.discard": { roles: makerOrAdmin, preparer: "unlessAdmin" },
  "version.retry": { roles: makerOrAdmin, preparer: "unlessAdmin" },
  "review.queue": { roles: checker },
  "review.decide": { roles: checker, preparer: "excluded" },
  "escalation.resolve": { roles: admin, preparer: "excluded" },
  release: { roles: admin, preparer: "excluded" },
  "release.adminReject": { roles: admin, preparer: "excluded" },
  "export.download": { roles: admin, orgAdmin: true },
  "campaign.manage": { roles: admin, orgAdmin: true },
  "members.manage": { roles: admin, orgAdmin: true },
  "campaign.create": { roles: [], orgAdmin: true, global: true },
  "rules.manage": { roles: [], orgAdmin: true, global: true },
  "users.resetLink": { roles: [], orgAdmin: true, global: true },
  "activity.view": { roles: admin, orgAdmin: true },
  "overrides.view": { roles: admin, orgAdmin: true },
  "ops.view": { roles: [], orgAdmin: true, global: true },
} as const satisfies Record<string, Permission>;

export type Action = keyof typeof matrix;
export interface ActorAccess {
  roles: readonly Role[];
  orgRole: OrgRole;
}

export function canAct(actor: ActorAccess, action: Action): boolean {
  const rule: Permission = matrix[action];
  return (rule.orgAdmin === true && actor.orgRole === "org_admin")
    || rule.roles.some((role) => actor.roles.includes(role));
}

export function authorizeAction(
  actor: ActorAccess,
  action: Action,
  version?: { isPreparer: boolean },
): "NOT_FOUND" | "FORBIDDEN" | null {
  const rule: Permission = matrix[action];
  if (!rule.global && !canAct(actor, "campaign.read")) return "NOT_FOUND";
  if (!canAct(actor, action)) return "FORBIDDEN";
  if (version && !version.isPreparer) {
    if (rule.preparer === "required") return "FORBIDDEN";
    if (rule.preparer === "unlessAdmin" && !actor.roles.includes("admin")) return "FORBIDDEN";
  }
  return null;
}

export function decisionAction(kind: DecisionKind, status: VersionStatus): Action {
  if (kind === "resolve_escalation") return "escalation.resolve";
  if (kind === "reject" && status === "approved") return "release.adminReject";
  return "review.decide";
}

export interface VersionActors {
  preparedBy: string;
  approvedBy?: string | null;
}

export function separationDenial(action: Action, actorId: string, version: VersionActors): string | null {
  const rule: Permission = matrix[action];
  if (rule.preparer === "excluded" && actorId === version.preparedBy) return "You prepared this version.";
  if (action === "release" && actorId === version.approvedBy) return "You approved this version.";
  return null;
}
