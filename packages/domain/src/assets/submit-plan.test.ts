import { describe, it, expect } from "vitest";
import { initialCheckRuns } from "./submit-plan.js";

describe("FR-ASSET-04 initial scoring work", () => {
  it("AC-ASSET-04.1 always plans three runs and records why a check is not applicable", () => {
    const logo = { checkType: "logo", channels: ["social"], intents: [] } as const;
    const plan = initialCheckRuns("social", "brand_identity", [logo], 0);
    expect(plan).toEqual([
      { checkType: "logo", status: "pending", naReason: null },
      { checkType: "brand", status: "na", naReason: "No applicable rule in the mapped pack." },
      { checkType: "mas", status: "na", naReason: "No product, rate or claim (brand identity)" },
    ]);
    expect(initialCheckRuns("print", "unclear", [], 0).map(({ status }) => status))
      .toEqual(["pending", "pending", "pending"]);
    expect(initialCheckRuns("social", "brand_identity", [logo], 1)[2]?.status).toBe("pending");
  });
});
