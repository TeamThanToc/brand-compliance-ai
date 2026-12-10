// Owner: M4 (Ownership.md). Unit tests of the Admin reject rule (FR-REL-07).
import { describe, expect, it } from "vitest";
import { IN_FLIGHT_STATUSES, checkAdminReject, isAdminReject, type AdminRejectInput } from "./admin-reject.js";

const ok = (): AdminRejectInput => ({
  version: { status: "approved", preparedBy: "usr-mai" },
  actor: { userId: "usr-an", campaignRoles: ["admin"] },
  expectedStatus: "approved",
  comment: "Legal asked for the new disclaimer wording.",
});

describe("FR-REL-07 Admin reject rule", () => {
  it("accepts an Admin who did not prepare the version, with a trimmed reason, and rejects for good", () => {
    expect(checkAdminReject({ ...ok(), comment: "  Wrong campaign end date.  " })).toEqual({ ok: true, comment: "Wrong campaign end date.", nextStatus: "rejected", actorRole: "admin" });
    expect(IN_FLIGHT_STATUSES).not.toContain("rejected");
  });

  it("refuses, in order: not Admin, the preparer, a stale screen, a version that is not approved, a short reason", () => {
    const code = (i: AdminRejectInput) => (checkAdminReject(i) as { code?: string }).code;
    expect(code({ ...ok(), actor: { userId: "usr-dung", campaignRoles: ["checker"] } })).toBe("FORBIDDEN");
    expect(code({ ...ok(), actor: { userId: "usr-mai", campaignRoles: ["maker", "admin"] } })).toBe("SEPARATION_OF_DUTIES");
    expect(code({ ...ok(), expectedStatus: "in_review" })).toBe("STALE_VERSION");
    expect(code({ ...ok(), version: { status: "released", preparedBy: "usr-mai" }, expectedStatus: "released" })).toBe("INVALID_TRANSITION");
    for (const comment of [undefined, null, "", "too short", "   short   "]) expect(code({ ...ok(), comment })).toBe("VALIDATION_FAILED");
    expect(code({ ...ok(), comment: "ten chars!" })).toBeUndefined();
  });

  it("records refused roles and separation as denied, not malformed or stale requests", () => {
    const recordAs = (i: AdminRejectInput) => (checkAdminReject(i) as { recordAs?: string | null }).recordAs;
    expect(recordAs({ ...ok(), actor: { userId: "usr-dung", campaignRoles: ["checker"] } })).toBe("denied");
    expect(recordAs({ ...ok(), actor: { userId: "usr-mai", campaignRoles: ["admin"] } })).toBe("denied");
    expect(recordAs({ ...ok(), comment: "" })).toBeNull();
    expect(recordAs({ ...ok(), expectedStatus: "in_review" })).toBeNull();
  });

  it("tells M3's route which rejects are Admin rejects", () => {
    expect(isAdminReject("reject", "approved")).toBe(true);
    expect(isAdminReject("reject", "in_review")).toBe(false);
    expect(isAdminReject("approve", "approved")).toBe(false);
  });
});
