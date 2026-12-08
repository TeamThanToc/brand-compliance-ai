// Owner: M4 (Ownership.md). Unit tests of the reading rules (FR-HIST-02, FR-HIST-03).
import { describe, expect, it } from "vitest";
import { canReadCampaign, canViewActivity, displayRefOf, seesRefusals, toSgt, visibleTo, type HistoryReader } from "./view.js";

const maker: HistoryReader = { orgRole: "member", campaignRoles: ["maker"] };
const makerChecker: HistoryReader = { orgRole: "member", campaignRoles: ["maker", "checker"] };
const admin: HistoryReader = { orgRole: "member", campaignRoles: ["admin"] };
const orgAdmin: HistoryReader = { orgRole: "org_admin", campaignRoles: [] };
const outsider: HistoryReader = { orgRole: "member", campaignRoles: [] };

describe("FR-HIST-02 who sees what", () => {
  const events = [{ outcome: "ok" as const }, { outcome: "denied" as const }, { outcome: "blocked" as const }];

  it("AC-HIST-02.2 keeps only ok rows for a Maker and every row for an Admin or org admin", () => {
    expect(visibleTo(maker, events)).toEqual([{ outcome: "ok" }]);
    expect(visibleTo(makerChecker, events)).toEqual([{ outcome: "ok" }]);
    expect(visibleTo(admin, events)).toEqual(events);
    expect(visibleTo(orgAdmin, events)).toEqual(events);
    expect(seesRefusals(maker)).toBe(false);
  });

  it("lets campaign members and org admins read, nobody else", () => {
    expect([maker, admin, orgAdmin].every(canReadCampaign)).toBe(true);
    expect(canReadCampaign(outsider)).toBe(false);
  });

  it("formats times in Singapore time with the zone stated, across midnight", () => {
    expect(toSgt("2026-12-01T02:00:00Z")).toBe("2026-12-01 10:00:00 SGT");
    expect(toSgt("2026-12-31T16:30:05.000Z")).toBe("2027-01-01 00:30:05 SGT");
    expect(() => toSgt("yesterday")).toThrow(RangeError);
  });

  it("builds readable references", () => {
    expect(displayRefOf("AS-101", 3)).toBe("AS-101 v3");
    expect(displayRefOf("AS-101", null)).toBe("AS-101");
    expect(displayRefOf(null, 3)).toBeNull();
  });
});

describe("FR-HIST-03 campaign activity access", () => {
  it("AC-HIST-03.1 opens the activity to Admins and org admins only", () => {
    expect(canViewActivity(admin)).toBe(true);
    expect(canViewActivity(orgAdmin)).toBe(true);
    expect(canViewActivity(makerChecker)).toBe(false);
    expect(canViewActivity(outsider)).toBe(false);
  });
});
