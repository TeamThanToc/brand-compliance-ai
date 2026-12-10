import { describe, expect, it } from "vitest";
import { discardBlock } from "./draft-policy.js";

describe("FR-ASSET-05 discard authorization and state", () => {
  it("AC-ASSET-05.2 refuses to discard a scoring version even for its preparer", () => {
    expect(discardBlock("maker", "maker", ["maker"], "scoring")).toBe("INVALID_TRANSITION");
  });

  it("AC-ASSET-05.1 permits the preparer and a campaign Admin to discard a draft", () => {
    expect(discardBlock("preparer", "preparer", ["maker"], "draft")).toBeNull();
    expect(discardBlock("preparer", "admin", ["admin"], "draft")).toBeNull();
    expect(discardBlock("preparer", "other-maker", ["maker"], "draft")).toBe("FORBIDDEN");
  });
});
