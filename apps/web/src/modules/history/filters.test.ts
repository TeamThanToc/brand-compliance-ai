import { describe, expect, it } from "vitest";
import { activityQuery, EMPTY_ACTIVITY_FILTERS } from "./filters";

describe("FR-HIST-03 campaign activity filters", () => {
  it("FR-HIST-03 sends the actor and asset filters to the activity route", () => {
    const q = activityQuery({ ...EMPTY_ACTIVITY_FILTERS, actorId: "usr_mai", assetId: "ast_101" }, 2);
    expect(q).toMatchObject({ actorId: "usr_mai", assetId: "ast_101", page: 2, pageSize: 25 });
  });

  it("FR-HIST-03 leaves out empty filters and reads dates as whole SGT days", () => {
    const q = activityQuery({ ...EMPTY_ACTIVITY_FILTERS, from: "2026-12-01", to: "2026-12-21" }, 1);
    expect(q).toEqual({ from: "2026-11-30T16:00:00Z", to: "2026-12-21T15:59:59Z", page: 1, pageSize: 25 });
  });
});
