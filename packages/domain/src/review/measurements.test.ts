import { describe, expect, it } from "vitest";
import { measurementRules, planDecision, type ReviewFacts } from "./decisions.js";
import type { ScoringRule } from "../scoring/runs.js";

const rule = (code: string, extra: Partial<ScoringRule> = {}): ScoringRule => ({
  id: code, code, checkType: "logo", status: "approved", appliesTo: "asset", channels: [], intents: [],
  severity: "major", needsManual: true, standardText: code + " text", ...extra,
});

const facts = (measurements?: string[]): ReviewFacts => ({
  status: "in_review",
  escalated: false,
  decisions: [],
  checks: {
    logo: { band: "pass", manualIds: [], locked: false },
    brand: { band: "pass", manualIds: [], locked: false },
    mas: { band: "pass", manualIds: [], locked: false },
  },
  ...(measurements ? { measurements } : {}),
});
const approve = (confirmedRuleCodes?: string[]) => ({ kind: "approve" as const, expectedStatus: "in_review" as const, ...(confirmedRuleCodes ? { confirmedRuleCodes } : {}) });

describe("FR-REVIEW-04 measured rules are confirmed by the Checker (ADR-040)", () => {
  it("takes the needs-manual rules of the pack that apply to a social or web asset", () => {
    const rules = [
      rule("NF-LG-04"),
      rule("NF-VI-03", { checkType: "brand" }),
      rule("NF-LG-01", { needsManual: false }),
      rule("NF-LG-09", { channels: ["print"] }),
      rule("NF-OP-01", { appliesTo: "process" }),
      rule("NF-LG-03", { status: "retired" }),
    ];
    expect(measurementRules(rules, "social", "education").map((r) => r.code)).toEqual(["NF-LG-04", "NF-VI-03"]);
    expect(measurementRules(rules, "web", "education").map((r) => r.code)).toEqual(["NF-LG-04", "NF-VI-03"]);
    expect(measurementRules(rules, "print", "education")).toEqual([]);
    expect(measurementRules(rules, null, "education")).toEqual([]);
  });

  it("refuses approval until every measured rule is confirmed, even with PASS in all checks", () => {
    for (const confirmed of [undefined, [], ["NF-LG-04"]]) {
      const plan = planDecision(facts(["NF-LG-04", "NF-VI-03"]), approve(confirmed), false);
      expect(plan).toMatchObject({ error: "VALIDATION_FAILED" });
      expect((plan as { message: string }).message).toContain("NF-VI-03");
    }
  });

  it("approves and keeps the confirmed codes for the record", () => {
    expect(planDecision(facts(["NF-LG-04"]), approve(["NF-LG-04", "NF-XX-99"]), false))
      .toMatchObject({ status: "approved", confirmedRuleCodes: ["NF-LG-04"] });
  });

  it("asks nothing when no rule needs a measurement, and never blocks a rejection", () => {
    expect(planDecision(facts(), approve(), false)).toMatchObject({ status: "approved" });
    expect(planDecision(facts(["NF-LG-04"]), { kind: "reject", expectedStatus: "in_review", comment: "Logo is too small." }, false))
      .toMatchObject({ status: "rejected" });
  });
});
