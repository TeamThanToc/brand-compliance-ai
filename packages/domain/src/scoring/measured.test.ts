import { describe, expect, it } from "vitest";
import type { Measurement } from "@bcai/contracts";
import { applyGates } from "./gates.js";
import { applyMeasurements, measurementsKeyOf } from "./measured.js";
import type { ScoringRule } from "./runs.js";

const rule = (code: string, checkType: ScoringRule["checkType"] = "logo"): ScoringRule => ({
  id: `r-${code}`, code, checkType, status: "approved", appliesTo: "asset", channels: [], intents: [], severity: "major", needsManual: true,
  standardText: `The standard text of ${code}, word for word.`,
});
const rules = [rule("NF-LG-04"), rule("NF-LG-09"), rule("NF-VI-01", "brand")];
const read = (result: Measurement["result"], page = 1, code = "NF-LG-04"): Measurement => ({ rule: code, result, page, evidence: `${code} ${result} on ${page}.` });
const apply = (measurements: Measurement[], extra: Partial<Parameters<typeof applyMeasurements>[0]> = {}) =>
  applyMeasurements({ checkType: "logo", channel: "social", pageCount: 1, rules, measurements, ...extra });
const gate = (findings: ReturnType<typeof apply>["findings"]) =>
  applyGates({ checkType: "logo", modelScore: 95, findings, uncertainty: "low", unreadableAreas: 0, unnamedMark: false, suspectedInjection: false });

describe("FR-SCORE-05 measured pixel rules (ADR-071)", () => {
  it("AC-SCORE-05.5 a measured breach of a major rule is a FAIL that cites the rule word for word", () => {
    const { findings, decided } = apply([read("fail")]);
    expect(findings).toEqual([expect.objectContaining({
      kind: "violation", ruleId: "r-NF-LG-04", severity: "major", quote: rules[0]!.standardText, quoteVerified: true, page: 1, evidence: "Measured: NF-LG-04 fail on 1.",
    })]);
    expect(decided).toEqual(["NF-LG-04"]);
    expect(gate(findings)).toMatchObject({ finalScore: 30, band: "fail", gatesApplied: ["G1"] });
  });

  it("AC-SCORE-05.5 a rule measured on every page without a breach adds nothing and is not asked of the model", () => {
    expect(apply([read("pass")])).toEqual({ findings: [], decided: ["NF-LG-04"] });
  });

  it("AC-SCORE-05.6 no measurement, or a page that could not be read, is a REVIEW and never a PASS", () => {
    for (const measurements of [[], [read("unknown")]]) {
      const { findings, decided } = apply(measurements);
      expect(findings).toEqual([expect.objectContaining({ kind: "manual_check", ruleCode: "NF-LG-04", quote: null })]);
      expect(decided).toEqual([]);
      expect(gate(findings)).toMatchObject({ finalScore: 70, band: "review", gatesApplied: ["G5"] });
    }
  });

  it("AC-SCORE-05.6 asks once per rule and names every page left open, beside the breaches found", () => {
    const { findings, decided } = apply([read("pass", 1), read("unknown", 2), read("fail", 3)], { pageCount: 4 });
    expect(findings.map((f) => [f.kind, f.page])).toEqual([["violation", 3], ["manual_check", 2]]);
    expect(findings[1]!.evidence).toContain("pages 2, 4");
    expect(decided).toEqual([]);
  });

  it("takes the worst of two answers for one page", () => {
    expect(apply([read("pass"), read("fail")]).findings[0]?.kind).toBe("violation");
    expect(apply([read("pass"), read("unknown")]).findings[0]?.kind).toBe("manual_check");
  });

  it("keeps to the check, the pack and channels with a display width", () => {
    expect(apply([read("fail", 1, "NF-VI-01")], { rules: [rules[1]!] })).toEqual({ findings: [], decided: [] });
    expect(apply([read("fail")], { checkType: "brand" }).findings).toEqual([expect.objectContaining({ ruleCode: "NF-VI-01", kind: "manual_check" })]);
    for (const channel of ["print", "event", "email"] as const) expect(apply([read("fail")], { channel })).toEqual({ findings: [], decided: [] });
  });

  it("FR-SCORE-12 gives the same key for the same measurements in any order", () => {
    expect(measurementsKeyOf([read("pass"), read("fail", 2)])).toBe(measurementsKeyOf([read("fail", 2), read("pass")]));
    expect(measurementsKeyOf([read("pass")])).not.toBe(measurementsKeyOf([read("fail")]));
  });
});
