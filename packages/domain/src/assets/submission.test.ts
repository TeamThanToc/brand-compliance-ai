import { expect, it } from "vitest";
import { editableDraftBlock, normalizeClaimValue } from "./submission.js";

it("AC-ASSET-02.2 and AC-ASSET-03.3 prevent records and claims from changing after submit", () => {
  expect(editableDraftBlock("maker-1", "maker-1", ["maker"], "scoring")).toBe("INVALID_TRANSITION");
});

it("AC-ASSET-02.4 prevents another Maker from editing the record", () => {
  expect(editableDraftBlock("maker-1", "maker-2", ["maker"], "draft")).toBe("FORBIDDEN");
});

it("AC-ASSET-03.2 rejects a claim field that is empty or only whitespace", () => {
  expect(normalizeClaimValue(" ")).toBeNull();
  expect(normalizeClaimValue("  0% interest for 30 days ")).toBe("0% interest for 30 days");
});
