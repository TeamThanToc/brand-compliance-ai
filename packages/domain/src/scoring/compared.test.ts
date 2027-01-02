// Owner: M2 (Ownership.md). The claim register against the artwork: what code concludes from what the model copied (ADR-072).
import { describe, expect, it } from "vitest";
import { compareWithRegister, repeatsCompared, settleModelBreach, type ExtractedCondition, type Extraction } from "./compared.js";
import { applyGates } from "./gates.js";
import type { ScoringRule } from "./runs.js";

const rule = (code: string, checkType: ScoringRule["checkType"], severity: ScoringRule["severity"] = "blocking"): ScoringRule => ({
  id: `r-${code}`, code, checkType, status: "approved", appliesTo: "asset", channels: [], intents: [], severity, needsManual: false,
  standardText: `The standard text of ${code}, word for word.`,
});
const MAS = [rule("FSG-03 §5.4", "mas"), rule("FSG-03 Ex 2.1(a)", "mas", "major"), rule("FSG-03 Ex 2.1(d)", "mas")];
const BRAND = [rule("NF-CH-03", "brand"), rule("NF-AD-02", "brand")];
const DEPOSIT = "Nera Term Deposit pays 3.20% p.a. for six months. There is a mandatory S$25 opening fee. New funds only.";

const fact = (kind: ExtractedCondition["kind"], text: string, at: string | null, page: number | null = at ? 1 : null, extra: Partial<ExtractedCondition> = {}): ExtractedCondition => ({
  source: "register", sourceQuote: text, fact: text, kind, artworkQuote: at, page, relation: at ? "stated" : "missing", ...extra,
});
const RATE = fact("benefit", "3.20% p.a.", "Earn 3.20% p.a.");
const compare = (extraction: Partial<Extraction>, extra: Partial<Parameters<typeof compareWithRegister>[0]> = {}) =>
  compareWithRegister({
    checkType: "mas", pageCount: 1, caption: null, claims: [{ text: DEPOSIT }], rules: MAS,
    extraction: { printedNumbers: [], conditions: [], promises: [], ...extraction }, ...extra,
  });
const band = (findings: ReturnType<typeof compare>, checkType: "mas" | "brand" = "mas") =>
  applyGates({ checkType, modelScore: 100, findings, uncertainty: "low", unreadableAreas: 0, unnamedMark: false, suspectedInjection: false });

const COMPLETE = [RATE, fact("term", "Held for 6 months", "Fixed for 6 months."), fact("fee", "S$25 opening fee", "S$25 opening fee."), fact("eligibility", "New funds only", "New funds only.")];
const without = (i: number, instead: ExtractedCondition) => COMPLETE.map((c, j) => (i === j ? instead : c));

describe("FR-SCORE-05 conditions of the claim register (ADR-072)", () => {
  it("AC-SCORE-05.7 every condition printed beside the offer adds nothing", () => {
    expect(compare({ conditions: COMPLETE })).toEqual([]);
  });

  it("AC-SCORE-05.7 a fee that the artwork leaves out is a FAIL that cites the rule word for word", () => {
    const findings = compare({ conditions: without(2, fact("fee", "S$25 opening fee", null)) });
    expect(findings).toEqual([expect.objectContaining({ kind: "violation", ruleCode: "FSG-03 §5.4", quote: MAS[0]!.standardText, quoteVerified: true, page: 1 })]);
    expect(findings[0]!.evidence).toContain("S$25 is not printed on the artwork");
    expect(band(findings)).toMatchObject({ finalScore: 30, band: "fail", gatesApplied: ["G1"] });
  });

  it("AC-SCORE-05.7 a missing holding period cites the holding-period rule, whatever its severity", () => {
    const findings = compare({ conditions: without(1, fact("term", "Held for 6 months", null)) });
    expect(findings).toEqual([expect.objectContaining({ kind: "violation", ruleCode: "FSG-03 Ex 2.1(a)", severity: "major" })]);
    expect(band(findings).band).toBe("fail");
    // Without that rule in the pack, the general one is cited.
    expect(compare({ conditions: without(1, fact("term", "Held for 6 months", null)) }, { rules: [MAS[0]!] })[0]!.ruleCode).toBe("FSG-03 §5.4");
  });

  it("AC-SCORE-05.7 a rate that contradicts the register is a FAIL that shows both texts", () => {
    const findings = compare({ conditions: without(0, fact("benefit", "3.20% p.a.", "Earn 3.50% p.a.", 1, { relation: "contradicted" })) });
    expect(findings).toEqual([expect.objectContaining({ kind: "violation" })]);
    expect(findings[0]!.evidence).toMatch(/3\.20% p\.a\..*3\.2% is not printed.*Earn 3\.50% p\.a\./);
  });

  it("AC-SCORE-05.8 the model and the numbers must agree: when only one of them misses a condition the Checker decides", () => {
    // The model misses it, but the amount stands on the artwork.
    const printed = compare({ printedNumbers: [{ page: 1, text: "A S$25 opening fee applies." }], conditions: without(2, fact("fee", "S$25 opening fee", null)) });
    // The model finds it, but the amount stands nowhere.
    const vague = compare({ conditions: without(2, fact("fee", "S$25 opening fee", "An opening fee applies.")) });
    // The condition has no amount to look for.
    const worded = compare({ conditions: without(3, fact("eligibility", "New funds only", null)) });
    // The amount stands in the caption, not on the artwork.
    const caption = compare({ conditions: without(2, fact("fee", "S$25 opening fee", null)) }, { caption: "S$25 opening fee applies." });
    // The model listed no fee at all.
    const unlisted = compare({ conditions: COMPLETE.filter((_, i) => i !== 2) });
    for (const findings of [printed, vague, worded, caption, unlisted]) {
      expect(findings).toEqual([expect.objectContaining({ kind: "manual_check", ruleCode: "FSG-03 §5.4", quote: null })]);
      expect(band(findings)).toMatchObject({ finalScore: 70, band: "review", gatesApplied: ["G5"] });
    }
    expect(unlisted[0]!.evidence).toContain("S$25");
    expect(caption[0]!.evidence).toContain("caption only");
  });

  it("AC-SCORE-05.8 an amount that is not in the register can never fail an asset", () => {
    const findings = compare({ conditions: [...COMPLETE, fact("fee", "S$99 closing fee", null)] });
    expect(findings).toEqual([expect.objectContaining({ kind: "manual_check" })]);
  });

  it("AC-SCORE-05.8 a benefit left out, practical information and other notes are not conditions", () => {
    expect(compare({ conditions: [...COMPLETE, fact("benefit", "Interest paid at maturity", null), fact("how_to", "Apply in the Nera app", null), fact("other", "Artwork is licensed", null)] })).toEqual([]);
  });

  it("AC-SCORE-05.9 on a carousel, a cap that first stands after the offer is a FAIL for both checks that have a rule on it", () => {
    const claims = [{ text: "10% cashback", limits: "Up to S$2 per cardholder." }];
    const cap = (page: number) => ({ conditions: [fact("benefit", "10% cashback", "10% cashback"), fact("cap", "Up to S$2", "Cashback is capped at S$2.", page)] });
    const mas = compare(cap(5), { pageCount: 5, claims });
    expect(mas).toEqual([expect.objectContaining({ kind: "violation", ruleCode: "FSG-03 Ex 2.1(d)", page: 1 })]);
    expect(mas[0]!.evidence).toContain("first stands on page 5, but page 1 already makes the offer");
    expect(band(mas).band).toBe("fail");
    const brand = compare(cap(5), { pageCount: 5, claims, checkType: "brand", rules: BRAND });
    expect(brand).toEqual([expect.objectContaining({ kind: "violation", ruleCode: "NF-CH-03" })]);

    expect(compare(cap(1), { pageCount: 5, claims })).toEqual([]);
    // Repeated on the first page although the model names a later one: the numbers count.
    expect(compare({ ...cap(5), printedNumbers: [{ page: 1, text: "S$2 cap." }] }, { pageCount: 5, claims })).toEqual([]);
    // A brochure has no first-card rule in its pack.
    expect(compare(cap(5), { pageCount: 5, claims, rules: [MAS[0]!] })).toEqual([]);
  });

  it("AC-SCORE-05.9 a first page that makes no offer needs no condition, and a worded condition on a later page is for the Checker", () => {
    const claims = [{ text: "10% cashback", limits: "Up to S$2. New cardholders only." }];
    const teaser = { conditions: [fact("benefit", "10% cashback", "10% cashback", 2), fact("cap", "Up to S$2", "S$2 cap.", 2), fact("eligibility", "New cardholders", "New cardholders", 2)] };
    expect(compare(teaser, { pageCount: 3, claims })).toEqual([]);
    const later = compare({ conditions: [fact("benefit", "10% cashback", "10% cashback"), fact("cap", "Up to S$2", "S$2 cap."), fact("eligibility", "New cardholders", "New cardholders", 3)] }, { pageCount: 3, claims });
    expect(later).toEqual([expect.objectContaining({ kind: "manual_check", ruleCode: "FSG-03 Ex 2.1(d)" })]);
  });

  it("AC-SCORE-05.10 a promise that no register entry supports is missing evidence, so REVIEW and not FAIL", () => {
    const promises = [{ artworkQuote: "Save 4 hours every month.", page: 1, registerQuote: null }];
    for (const [checkType, rules, code] of [["mas", MAS, "FSG-03 §5.4"], ["brand", BRAND, "NF-AD-02"]] as const) {
      const findings = compare({ conditions: COMPLETE, promises }, { checkType, rules });
      expect(findings).toEqual([expect.objectContaining({ kind: "missing_evidence", ruleCode: code })]);
      expect(band(findings, checkType)).toMatchObject({ band: "review", gatesApplied: ["G4"] });
    }
    expect(compare({ conditions: COMPLETE, promises: [{ artworkQuote: "Earn 3.20% p.a.", page: 1, registerQuote: "pays 3.20% p.a. for six months" }] })).toEqual([]);
    // A source the model made up is no source.
    expect(compare({ conditions: COMPLETE, promises: [{ artworkQuote: "Zero risk.", page: 1, registerQuote: "Returns are guaranteed by the bank" }] })).toHaveLength(1);
  });

  /** What a breach the model reports itself counts as, after the comparison. */
  const settle = (finding: { ruleCode?: string; artworkQuote?: string | null; evidence?: string; page?: number }, extraction: Partial<Extraction>, extra: { pageCount?: number; claims?: { text: string }[] } = {}) => {
    const input = { checkType: "mas" as const, pageCount: 1, claims: [{ text: DEPOSIT }], ...extra, extraction: { printedNumbers: [], conditions: [], promises: [], ...extraction } };
    return settleModelBreach({ ruleCode: "FSG-03 §5.4", artworkQuote: null, evidence: "", page: 1, ...finding }, input, compareWithRegister({ ...input, caption: null, rules: MAS }));
  };

  it("AC-SCORE-05.10 a breach the model reports for a promise without a source is missing evidence, unless the artwork prints conditions against it", () => {
    const promises = [{ artworkQuote: "Singapore's best savings rate", page: 1, registerQuote: null }];
    const finding = { artworkQuote: "Singapore's best savings rate", evidence: "A superlative without support." };
    expect(settle(finding, { conditions: COMPLETE, promises })).toBe("missing_evidence");
    expect(settle({ ...finding, artworkQuote: "Zero risk" }, { conditions: COMPLETE, promises })).toBe("violation");
    expect(settle({ ...finding, artworkQuote: null }, { conditions: COMPLETE, promises })).toBe("violation");
    expect(settle(finding, { conditions: [...COMPLETE, fact("cap", "Capped at S$2", "Capped at S$2.", 1, { source: "asset" })], promises })).toBe("violation");
  });

  it("AC-SCORE-05.8 a missing condition the model reports as a breach fails only when the comparison confirms it", () => {
    const worded = without(3, fact("eligibility", "New funds only", null));
    expect(settle({ evidence: "The asset omits the criterion 'New funds only' of the register." }, { conditions: worded })).toBe("manual_check");
    const fee = { evidence: "The mandatory S$25 opening fee is not mentioned." };
    expect(settle(fee, { conditions: without(2, fact("fee", "S$25 opening fee", null)) })).toBe("violation");
    expect(settle(fee, { conditions: without(2, fact("fee", "S$25 opening fee", null)), printedNumbers: [{ page: 1, text: "S$25 opening fee" }] })).toBe("manual_check");
    // A breach about something else stays one.
    expect(settle({ evidence: "The disclosure is too faint to read." }, { conditions: worded })).toBe("violation");
  });

  it("AC-SCORE-05.9 a page before the offer needs no condition, so a breach the model reports there is for the Checker", () => {
    const conditions = COMPLETE.map((c) => ({ ...c, page: 2 }));
    const teaser = { pageCount: 2 };
    expect(settle({ ruleCode: "FSG-03 Ex 2.1(d)", evidence: "No disclosure on the first frame." }, { conditions }, teaser)).toBe("manual_check");
    expect(settle({ evidence: "Page 1 relies on the next frame.", page: 1 }, { conditions }, teaser)).toBe("manual_check");
    expect(settle({ evidence: "The disclosure is too faint to read.", page: 2 }, { conditions }, teaser)).toBe("violation");
    // The comparison found the condition after the offer: the breach stands.
    const late = COMPLETE.map((c) => (c.kind === "fee" ? { ...c, page: 2 } : c));
    expect(settle({ ruleCode: "FSG-03 Ex 2.1(d)", evidence: "The fee stands on page 2." }, { conditions: late }, teaser)).toBe("violation");
  });

  it("AC-SCORE-05.11 a breach the model reports for the same rule and the same missing amount repeats the comparison", () => {
    const compared = compare({ conditions: without(2, fact("fee", "S$25 opening fee", null)) });
    const repeats = (evidence: string, ruleCode: string | null = "FSG-03 §5.4", findings = compared) => repeatsCompared({ ruleCode, evidence }, findings);
    expect(repeats("The asset omits the mandatory S$25 opening fee required in the register.")).toBe(true);
    // Another rule, another amount, or no amount at all says something the comparison did not say.
    expect(repeats("The S$25 opening fee is missing.", "FSG-03 Ex 2.1(a)")).toBe(false);
    expect(repeats("The S$25 opening fee and the S$100 minimum are missing.")).toBe(false);
    expect(repeats("The disclosure is too faint to read.")).toBe(false);
    // A question for the Checker, or a condition that stands on a later page, is not the same finding.
    const asked = compare({ conditions: without(2, fact("fee", "S$25 opening fee", null)) }, { caption: "S$25 opening fee applies." });
    expect(repeats("The S$25 opening fee is missing.", "FSG-03 §5.4", asked)).toBe(false);
    const late = compare({ conditions: COMPLETE.map((c) => (c.kind === "fee" ? { ...c, page: 2 } : c)) }, { pageCount: 2 });
    expect(late).toEqual([expect.objectContaining({ kind: "violation", ruleCode: "FSG-03 Ex 2.1(d)" })]);
    expect(repeats("The S$25 opening fee is missing on page 1.", "FSG-03 Ex 2.1(d)", late)).toBe(false);
  });

  it("AC-SCORE-05.7 a pack without these rules concludes nothing", () => {
    expect(compare({ conditions: without(2, fact("fee", "S$25 opening fee", null)), promises: [{ artworkQuote: "Free forever", page: 1, registerQuote: null }] }, { rules: [] })).toEqual([]);
  });
});

describe("FR-SCORE-05 one fact written in two ways (ADR-072)", () => {
  it("AC-SCORE-05.7 '100 monthly contributions' in the register is the '100 months' on the artwork", () => {
    // A demo artwork (UAT, 2 January 2027): the Checker was told that 100 is not printed on the artwork.
    const register = "At zero starting balance with no interest or fees, 100 monthly contributions of S$1,000 total S$100,000.";
    const line = "S$1,000 a month × 100 months equals S$100,000 in contributions.";
    const findings = compare({
      printedNumbers: [{ page: 1, text: line }],
      conditions: [fact("term", "100 monthly contributions of S$1,000", line, 1, { sourceQuote: register })],
    }, { claims: [{ text: register }] });
    expect(findings).toEqual([]);
  });
});
