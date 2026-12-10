import { describe, expect, it } from "vitest";
import pages from "./nf-bg-pages.json";
import { flagDraftMismatches, parseNfBgPages } from "./extraction.js";

describe("FR-RULE-02 NF-BG page extraction", () => {
  it("AC-RULE-02.1 finds all 68 complete rules and places NF-LG-09 on page 13", () => {
    const rules = parseNfBgPages(pages);
    expect(rules).toHaveLength(68);
    expect(new Set(rules.map((rule) => rule.code)).size).toBe(68);
    expect(rules.every((rule) => rule.standardText && rule.howToCheck && rule.testCase)).toBe(true);
    expect(rules.find((rule) => rule.code === "NF-LG-09")?.page).toBe(13);
  });
});

it("AC-RULE-03.1 keeps a model draft with a mismatch while accepting a normalized source quote", () => {
  const base = { title: "Demo rule", howToCheck: "", testCase: "", page: 1 };
  const candidates = [
    { ...base, code: "DEMO-1", standardText: "Keep  the logo clear." },
    { ...base, code: "DEMO-2", standardText: "Replace the logo." },
  ];
  const flagged = flagDraftMismatches(candidates, ["Keep\nthe logo clear."]);
  expect(flagged.map(({ textMismatchFlag }) => textMismatchFlag)).toEqual([false, true]);
  expect(flagged).toHaveLength(2);
});
