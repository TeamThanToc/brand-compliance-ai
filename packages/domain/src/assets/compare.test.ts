import { describe, expect, it } from "vitest";
import { compareFindings, type ComparableFinding } from "./compare.js";

function finding(checkType: ComparableFinding["checkType"], ruleCode: string): ComparableFinding {
  return { checkType, ruleCode, summary: ruleCode };
}

describe("FR-ASSET-07 finding comparison", () => {
  it("AC-ASSET-07.2 classifies a finding by both check and rule code", () => {
    const previous = [finding("logo", "NF-LG-01"), finding("brand", "NF-BG-02")];
    const current = [finding("logo", "NF-LG-01"), finding("mas", "NF-BG-02")];

    expect(compareFindings(previous, current)).toEqual([
      { ...current[0], status: "unchanged" },
      { ...current[1], status: "new" },
      { ...previous[1], status: "resolved" },
    ]);
  });

  it("AC-ASSET-07.2 groups multiple evidence regions from a single check and rule", () => {
    const first = finding("brand", "NF-BG-02");
    expect(compareFindings([], [first, first])).toEqual([{ ...first, status: "new" }]);
  });
});
