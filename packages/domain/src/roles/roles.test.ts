import { describe, expect, it } from "vitest";
import { authorizeAction, canAct, decisionAction, separationDenial, type Action } from "./index.js";
import type { DecisionKind, Role } from "@bcai/contracts";

const srsMatrix = {
  "campaign.read": "MCAO",
  "asset.create": "M",
  "version.upload": "M",
  "version.edit": "M",
  "version.submit": "M",
  "version.discard": "MA",
  "version.retry": "MA",
  "review.queue": "C",
  "review.decide": "C",
  "escalation.resolve": "A",
  release: "A",
  "release.adminReject": "A",
  "export.download": "AO",
  "campaign.manage": "AO",
  "members.manage": "AO",
  "campaign.create": "O",
  "rules.manage": "O",
  "users.resetLink": "O",
  "activity.view": "AO",
  "overrides.view": "AO",
  "ops.view": "O",
} satisfies Record<Action, string>;

const access = [
  ["M", ["maker"], "member"],
  ["C", ["checker"], "member"],
  ["A", ["admin"], "member"],
  ["O", [], "org_admin"],
] as const;

describe("SRS permission matrix", () => {
  it("AC-ROLE-01.1 matches every matrix cell", () => {
    for (const [action, permitted] of Object.entries(srsMatrix)) {
      for (const [code, roles, orgRole] of access) {
        expect(canAct({ roles, orgRole }, action as Action), `${action}: ${code}`).toBe(permitted.includes(code));
      }
    }
  });

  it("returns 404 for outsiders and 403 for members lacking the role", () => {
    expect(authorizeAction({ roles: [], orgRole: "member" }, "review.decide")).toBe("NOT_FOUND");
    expect(authorizeAction({ roles: ["maker"], orgRole: "member" }, "review.decide")).toBe("FORBIDDEN");
    expect(authorizeAction({ roles: [], orgRole: "org_admin" }, "review.decide")).toBe("FORBIDDEN");
    expect(authorizeAction({ roles: ["checker"], orgRole: "org_admin" }, "review.decide")).toBeNull();
  });

  it("selects the actor role from the decision kind and the stored version status", () => {
    expect(decisionAction("reject", "approved")).toBe("release.adminReject");
    expect(decisionAction("reject", "in_review")).toBe("review.decide");
    expect(decisionAction("resolve_escalation", "in_review")).toBe("escalation.resolve");
  });

  it("blocks preparers from all decisions and both preparers and approving Checkers from release", () => {
    const kinds: DecisionKind[] = ["approve", "reject", "override", "escalate", "resolve_escalation", "confirm_na"];
    for (const kind of kinds) {
      expect(separationDenial(decisionAction(kind, "in_review"), "preparer", { preparedBy: "preparer" }))
        .toBe("You prepared this version.");
    }
    const version = { preparedBy: "preparer", approvedBy: "approver" };
    expect(separationDenial("release", "preparer", version)).toBe("You prepared this version.");
    expect(separationDenial("release", "approver", version)).toBe("You approved this version.");
    expect(separationDenial("release", "another-admin", version)).toBeNull();
    expect(separationDenial("release.adminReject", "preparer", version)).toBe("You prepared this version.");
  });

  it("applies preparer-only rules even when one person has multiple roles", () => {
    const roles: Role[] = ["maker", "admin"];
    const actor = { roles, orgRole: "member" as const };
    expect(authorizeAction(actor, "version.edit", { isPreparer: false })).toBe("FORBIDDEN");
    expect(authorizeAction(actor, "version.retry", { isPreparer: false })).toBeNull();
    expect(authorizeAction({ ...actor, roles: ["maker"] }, "version.discard", { isPreparer: false })).toBe("FORBIDDEN");
  });
});
