import { describe, expect, it } from "vitest";
import { safeNextPath } from "./next-path";

describe("FR-AUTH-01 return to the page that was open before Sign in", () => {
  it("FR-AUTH-01 keeps an internal path with its query", () => {
    expect(safeNextPath("/campaigns/cmp_q1/activity?outcome=denied")).toBe("/campaigns/cmp_q1/activity?outcome=denied");
  });

  it("FR-AUTH-01 falls back to Home for a missing, external or looping next", () => {
    for (const bad of [null, undefined, "", "https://example.com/x", "//example.com/x", "/\\example.com", "javascript:alert(1)", "/sign-in", "/sign-in?next=%2F"]) {
      expect(safeNextPath(bad), String(bad)).toBe("/");
    }
  });
});
