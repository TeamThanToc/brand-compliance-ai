// Owner: M2 (Ownership.md). Check 01: code looks up every logo that the model listed (ADR-073).
import { describe, expect, it } from "vitest";
import { applyGates } from "./gates.js";
import { foreignMarks, repeatsForeignMark, type SeenMark } from "./marks.js";
import type { ScoringRule } from "./runs.js";

const LG09: ScoringRule = {
  id: "r-lg09", code: "NF-LG-09", checkType: "logo", status: "approved", appliesTo: "asset", channels: [], intents: [], severity: "blocking", needsManual: false,
  standardText: "The standard text of NF-LG-09, word for word.",
};
const BOX = { x: 0.41, y: 0.48, width: 0.18, height: 0.08 };
const mark = (name: string | null, extra: Partial<SeenMark> = {}): SeenMark => ({ name, page: 1, region: BOX, matched: null, confidence: 0.95, ...extra });
const OWN = mark("Nera Finance", { region: { x: 0.06, y: 0.06, width: 0.45, height: 0.12 }, matched: "Nera Finance Primary Logo" });
const look = (seen: SeenMark[], allowed: string[] = [], rules = [LG09]) => foreignMarks({ seen, allowed, rules });
const band = (findings: ReturnType<typeof look>) =>
  applyGates({ checkType: "logo", modelScore: 100, findings, uncertainty: "low", unreadableAreas: 0, unnamedMark: false, suspectedInjection: false });

describe("FR-SCORE-05 logos against the allowed marks (ADR-073)", () => {
  it("AC-SCORE-05.12 a bank's logo that the model lists but does not report is a FAIL that names it", () => {
    // The answer that passed a bank's logo with 100 (UAT, 2 January 2027).
    const findings = look([OWN, mark("OCBC Bank")]);
    expect(findings).toEqual([expect.objectContaining({ kind: "violation", ruleCode: "NF-LG-09", quote: LG09.standardText, quoteVerified: true, page: 1 })]);
    expect(findings[0]!.evidence).toContain('"OCBC Bank"');
    expect(findings[0]!.region).toMatchObject(BOX);
    expect(band(findings)).toMatchObject({ finalScore: 30, band: "fail", gatesApplied: ["G1"] });
  });

  it("AC-SCORE-05.12 the brand's own logo adds nothing, in any variant and with or without a match", () => {
    expect(look([OWN, mark("Nera Finance Logo"), mark("NERA"), mark("Nera Pay")])).toEqual([]);
    expect(look([mark("Generali")])).toHaveLength(1); // a name that only contains the letters
  });

  it("AC-SCORE-05.12 an allowed mark adds nothing, by its name or by the label the model matched", () => {
    expect(look([mark("PayNow")], ["PayNow Singapore"])).toEqual([]);
    expect(look([mark("Purple P symbol", { matched: " paynow  SINGAPORE " })], ["PayNow Singapore"])).toEqual([]);
    expect(look([mark("Visa")], ["PayNow Singapore"])).toHaveLength(1);
    // A label the model made up is not an allowed mark.
    expect(look([mark("OCBC Bank", { matched: "OCBC Bank" })])).toHaveLength(1);
  });

  it("AC-SCORE-05.13 a mark the model is unsure of is for the Checker, never a FAIL", () => {
    const findings = look([mark("OCBC Bank", { confidence: 0.5 })]);
    expect(findings).toEqual([expect.objectContaining({ kind: "manual_check", ruleCode: "NF-LG-09", quote: null })]);
    expect(band(findings)).toMatchObject({ band: "review", gatesApplied: ["G5"] });
  });

  it("AC-SCORE-05.13 a mark without a name, or a pack without NF-LG-09, gives no conclusion here", () => {
    expect(look([mark(null), mark("  ")])).toEqual([]);
    expect(look([mark("OCBC Bank")], [], [])).toEqual([]);
  });

  it("AC-SCORE-05.12 one mark on one page is one finding; on two pages it is two", () => {
    expect(look([mark("OCBC Bank"), mark("OCBC  bank", { confidence: 0.6 })])).toEqual([expect.objectContaining({ kind: "violation" })]);
    expect(look([mark("OCBC Bank"), mark("OCBC Bank", { page: 3 })]).map((f) => f.page)).toEqual([1, 3]);
  });

  it("AC-SCORE-05.12 the model's own report of the same logo is not shown a second time; another breach stays", () => {
    const found = look([mark("OCBC Bank")]);
    const said = { ruleCode: "NF-LG-09", page: 1, evidence: "OCBC Bank logo appears on the card.", artworkQuote: null, region: { x: 0, y: 0, width: 1, height: 1 } };
    expect(repeatsForeignMark(said, found)).toBe(true);
    expect(repeatsForeignMark({ ...said, evidence: "A bank logo appears on the card.", region: { x: 0.42, y: 0.48, width: 0.16, height: 0.08 } }, found)).toBe(true);
    expect(repeatsForeignMark({ ...said, evidence: "A Visa logo stands in the corner.", region: { x: 0.9, y: 0.9, width: 0.1, height: 0.1 } }, found)).toBe(false);
    expect(repeatsForeignMark({ ...said, page: 2 }, found)).toBe(false);
    expect(repeatsForeignMark({ ...said, ruleCode: "NF-LG-10" }, found)).toBe(false);
  });
});
