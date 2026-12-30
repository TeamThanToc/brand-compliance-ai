import { describe, expect, it } from "vitest";
import { applyMeasured, type MeasuredRule, type Measurement } from "./measured.js";

const rules: MeasuredRule[] = [
  { id: "r-size", code: "NF-LG-04", checkType: "logo", severity: "major" },
  { id: "r-colour", code: "NF-VI-01", checkType: "brand", severity: "major" },
];
const pass = { finalScore: 100, band: "pass" as const, gatesApplied: [], reason: "Looks compliant." };
const small: Measurement = { rule: "NF-LG-04", band: "fail", page: 1, evidence: "143.00 CSS px wide, minimum 144 CSS px." };

describe("FR-SCORE-05 a measured breach binds the score (ADR-071)", () => {
  it("turns a model PASS into FAIL and records the measurement as a finding", () => {
    const out = applyMeasured("logo", pass, [], [small], rules);
    expect(out.result).toMatchObject({ finalScore: 30, band: "fail", gatesApplied: ["G1"] });
    expect(out.result.reason).toBe("Measured: NF-LG-04 143.00 CSS px wide, minimum 144 CSS px. Looks compliant.");
    expect(out.added).toEqual([expect.objectContaining({ kind: "violation", ruleId: "r-size", ruleCode: "NF-LG-04", severity: "major", page: 1, confidence: 1 })]);
  });

  it("caps a page that could not be measured at REVIEW for the Checker", () => {
    const out = applyMeasured("logo", pass, [], [{ ...small, band: "review" }], rules);
    expect(out.result).toMatchObject({ finalScore: 70, band: "review", gatesApplied: ["G5"] });
    expect(out.added[0]?.kind).toBe("manual_check");
  });

  it("replaces the no-FAIL-without-proof floor, because the measurement is the proof", () => {
    const out = applyMeasured("logo", { ...pass, finalScore: 31, band: "review", gatesApplied: ["G3"] }, [], [small], rules);
    expect(out.result).toMatchObject({ finalScore: 30, band: "fail", gatesApplied: ["G1"] });
  });

  it("leaves other checks, and rules outside the pack, alone", () => {
    expect(applyMeasured("brand", pass, [], [small], rules)).toEqual({ result: pass, added: [] });
    expect(applyMeasured("logo", pass, [], [small], [])).toEqual({ result: pass, added: [] });
  });

  it("does not repeat a finding that a reused result already carries", () => {
    const first = applyMeasured("logo", pass, [], [small], rules);
    expect(applyMeasured("logo", first.result, first.added, [small], rules)).toEqual({ result: first.result, added: [] });
  });
});
