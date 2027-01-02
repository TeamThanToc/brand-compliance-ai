// Owner: M6 (Ownership.md). FR-RULE-05: a guideline that cannot be read does not close the Rule packs page.
import type { Rule } from "@bcai/contracts";
import { describe, expect, it } from "vitest";
import { packRules, type GuidelineRead } from "./pack-rules";

const read = (code: string, ids: string[] | null, failed = false): GuidelineRead => ({
  guideline: { id: `g-${code}`, code, versionLabel: "v1" }, rules: ids && ids.map((id) => ({ id }) as Rule), failed,
});

describe("FR-RULE-05 rules for a new pack version", () => {
  it("AC-RULE-05.3 waits while a guideline is still loading", () => {
    expect(packRules([read("NF-BG", ["a"]), read("FSG-03", null)]).settled).toBe(false);
    expect(packRules([read("NF-BG", ["a"]), read("FSG-03", ["b"])])).toMatchObject({ settled: true, unreadable: [] });
  });

  it("AC-RULE-05.3 one unreadable guideline is named, and the rules of the others can still be used", () => {
    const got = packRules([read("NF-BG", ["a", "b"]), read("DEMO", null, true)]);
    expect(got).toMatchObject({ settled: true, unreadable: ["DEMO v1"] });
    expect(got.rules.map((r) => r.id)).toEqual(["a", "b"]);
    expect(got.canStartFrom({ ruleIds: ["a", "b"] })).toBe(true);
  });

  it("AC-RULE-05.3 a pack that holds a rule of the unreadable guideline cannot be copied, so no rule is lost in silence", () => {
    expect(packRules([read("NF-BG", ["a"]), read("DEMO", null, true)]).canStartFrom({ ruleIds: ["a", "x"] })).toBe(false);
    // A rule that was deleted long ago does not matter when every guideline was read.
    expect(packRules([read("NF-BG", ["a"])]).canStartFrom({ ruleIds: ["a", "x"] })).toBe(true);
  });

  it("AC-RULE-05.3 rules read earlier stay usable when a later refresh fails", () => {
    expect(packRules([read("NF-BG", ["a"], true)])).toMatchObject({ settled: true, unreadable: [] });
  });
});
