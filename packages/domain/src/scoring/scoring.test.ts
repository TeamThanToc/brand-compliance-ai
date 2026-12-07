// Owner: M2 (Ownership.md). Unit tests of the scoring rules: which checks run (FR-SCORE-01), quote verification
// (FR-SCORE-04) and score gates (FR-SCORE-05, FR-SCORE-14).
import { describe, expect, it } from "vitest";
import {
  BRAND_IDENTITY_NA_REASON,
  FSG03_SCOPE_NOTE,
  UNCLEAR_SCOPE_EVIDENCE,
  applyGates,
  normaliseText,
  quoteSimilarity,
  resolveRuns,
  verifyQuote,
  type GateFinding,
  type GateInput,
  type ScoringRule,
} from "./index.js";

let seq = 0;
function rule(code: string, checkType: ScoringRule["checkType"], extra: Partial<ScoringRule> = {}): ScoringRule {
  return {
    id: `rule-${++seq}`,
    code,
    checkType,
    status: "approved",
    appliesTo: "asset",
    channels: [],
    intents: [],
    severity: "major",
    needsManual: false,
    standardText: `${code} standard text, long enough to quote.`,
    ...extra,
  };
}

/** A small stand-in for NF-PACK-SG-PRINT: logo, brand and MAS rules for every channel. */
const printPack: ScoringRule[] = [
  rule("NF-LG-09", "logo", { severity: "blocking" }),
  rule("NF-VI-01", "brand"),
  rule("NF-AD-03", "brand", { intents: ["product_offer"] }),
  rule("FSG-03-5.3", "mas"),
  rule("NF-OP-05", "brand", { appliesTo: "process" }),
  rule("NF-CH-02", "brand", { status: "draft" }),
];

describe("which checks run (FR-SCORE-01)", () => {
  it("AC-SCORE-01.1 print, product_offer and the print pack: all three checks pending and Check 03 carries the FSG-03 scope note", () => {
    const plan = resolveRuns({ channel: "print", intent: "product_offer", claimCount: 1, rules: printPack });
    expect(plan.runs.map((r) => [r.checkType, r.status])).toEqual([
      ["logo", "pending"],
      ["brand", "pending"],
      ["mas", "pending"],
    ]);
    const mas = plan.runs.find((r) => r.checkType === "mas")!;
    expect(mas.scopeNote).toBe(FSG03_SCOPE_NOTE);
    expect(plan.runs.find((r) => r.checkType === "brand")!.scopeNote).toBeNull();
    // Process rules and rules that are not approved are never scored.
    expect(plan.runs.find((r) => r.checkType === "brand")!.rules.map((r) => r.code)).toEqual(["NF-VI-01", "NF-AD-03"]);
  });

  it("AC-SCORE-01.1 the FSG-03 note also applies to the event channel, and not to digital channels", () => {
    const note = (channel: "event" | "social") =>
      resolveRuns({ channel, intent: "product_offer", claimCount: 1, rules: printPack }).runs.find((r) => r.checkType === "mas")!.scopeNote;
    expect(note("event")).toBe(FSG03_SCOPE_NOTE);
    expect(note("social")).toBeNull();
  });

  it("AC-SCORE-01.2 brand_identity and no claims: Check 03 is N/A with the brand-identity reason and Checks 01–02 are pending", () => {
    const plan = resolveRuns({ channel: "social", intent: "brand_identity", claimCount: 0, rules: printPack });
    const byType = Object.fromEntries(plan.runs.map((r) => [r.checkType, r]));
    expect(byType.mas!.status).toBe("na");
    expect(byType.mas!.naReason).toBe(BRAND_IDENTITY_NA_REASON);
    expect(byType.mas!.naReason).toBe("No product, rate or claim (brand identity)");
    expect(byType.logo!.status).toBe("pending");
    expect(byType.brand!.status).toBe("pending");
  });

  it("AC-SCORE-01.3 brand_identity with one claim: Check 03 is pending", () => {
    const plan = resolveRuns({ channel: "social", intent: "brand_identity", claimCount: 1, rules: printPack });
    expect(plan.runs.find((r) => r.checkType === "mas")!.status).toBe("pending");
  });

  it("AC-SCORE-01.1 a check with no applicable rule is N/A with a reason and needs no model call", () => {
    const plan = resolveRuns({ channel: "web", intent: "education", claimCount: 0, rules: [rule("NF-VI-01", "brand", { channels: ["print"] })] });
    const logo = plan.runs.find((r) => r.checkType === "logo")!;
    expect(logo.status).toBe("na");
    expect(logo.naReason).toMatch(/no rule/i);
  });

  it("AC-SCORE-01.4 intent unclear runs every check and asks for a scope manual check", () => {
    const plan = resolveRuns({ channel: "social", intent: "unclear", claimCount: 0, rules: printPack });
    expect(plan.runs.every((r) => r.status === "pending")).toBe(true);
    expect(plan.scopeManualCheck).toBe(true);
    expect(UNCLEAR_SCOPE_EVIDENCE).toMatch(/intent/i);
  });
});

describe("quote verification (FR-SCORE-04)", () => {
  const LG09 =
    "Không đặt logo, nhãn hiệu hoặc biểu tượng của bên thứ ba cạnh logo Nera Finance khi chưa có thỏa thuận đồng thương hiệu được phê duyệt.";
  const pack = new Map([["NF-LG-09", LG09]]);

  it("AC-SCORE-04.1 a quote equal to NF-LG-09's standard text except for spacing and one diacritic is verified", () => {
    const quote = LG09.replace("thứ ba", "thu ba").replace(/ /g, "  ").replace("logo Nera", "logo\nNera");
    expect(verifyQuote({ quote, ruleCode: "NF-LG-09", packRules: pack })).toBe(true);
  });

  it("AC-SCORE-04.1 an excerpt of the standard text of at least 15 characters is verified", () => {
    expect(verifyQuote({ quote: "logo, nhãn hiệu hoặc biểu tượng của bên thứ ba", ruleCode: "NF-LG-09", packRules: pack })).toBe(true);
  });

  it("AC-SCORE-04.1 normalisation is Unicode NFC, collapsed whitespace and lower case", () => {
    const decomposed = "Thỏa".normalize("NFD");
    expect(normaliseText(`  ${decomposed}\t  THUẬN `)).toBe("thỏa thuận");
  });

  it("AC-SCORE-04.2 a quote citing a code that is not in the run's pack is not verified", () => {
    expect(verifyQuote({ quote: LG09, ruleCode: "NF-LG-99", packRules: pack })).toBe(false);
    expect(verifyQuote({ quote: LG09, ruleCode: null, packRules: pack })).toBe(false);
  });

  it("AC-SCORE-04.2 a short, empty or invented quote is not verified", () => {
    expect(verifyQuote({ quote: "logo Nera", ruleCode: "NF-LG-09", packRules: pack })).toBe(false);
    expect(verifyQuote({ quote: null, ruleCode: "NF-LG-09", packRules: pack })).toBe(false);
    expect(verifyQuote({ quote: "Ads must always show the APR in bold red letters.", ruleCode: "NF-LG-09", packRules: pack })).toBe(false);
    expect(quoteSimilarity("abcdefghijklmnopqrst", "zzzzzzzzzzzzzzzzzzzzzzzz")).toBeLessThan(0.9);
  });
});

const base: GateInput = { checkType: "brand", modelScore: 80, findings: [], uncertainty: "low", unreadableAreas: 0, unnamedMark: false, suspectedInjection: false };
const blocking: GateFinding = { kind: "violation", severity: "blocking", quoteVerified: true, confidence: 0.8 };

describe("score gates (FR-SCORE-05)", () => {
  it("AC-SCORE-05.1 model score 95 and a verified blocking NF-LG-09 finding with confidence 0.8: final ≤ 30, FAIL, G1", () => {
    const out = applyGates({ ...base, checkType: "logo", modelScore: 95, findings: [blocking] });
    expect(out.finalScore).toBeLessThanOrEqual(30);
    expect(out.band).toBe("fail");
    expect(out.gatesApplied).toContain("G1");
  });

  it("AC-SCORE-05.1 a blocking finding that is unverified or below confidence 0.7 does not trigger G1", () => {
    expect(applyGates({ ...base, modelScore: 95, findings: [{ ...blocking, quoteVerified: false }] }).gatesApplied).not.toContain("G1");
    expect(applyGates({ ...base, modelScore: 95, findings: [{ ...blocking, confidence: 0.69 }] }).gatesApplied).not.toContain("G1");
  });

  it("AC-SCORE-05.2 model score 10 and no verified blocking finding: final ≥ 31 (REVIEW) and G3", () => {
    const out = applyGates({ ...base, modelScore: 10, findings: [{ ...blocking, quoteVerified: false }] });
    expect(out.finalScore).toBeGreaterThanOrEqual(31);
    expect(out.band).toBe("review");
    expect(out.gatesApplied).toContain("G3");
  });

  it("AC-SCORE-05.4 a logo possibly below the NF-LG-04 minimum size: a manual_check finding caps the band at REVIEW (G5)", () => {
    const out = applyGates({ ...base, checkType: "logo", modelScore: 92, findings: [{ kind: "manual_check", severity: "major", quoteVerified: true, confidence: 0.5 }] });
    expect(out.band).toBe("review");
    expect(out.finalScore).toBeLessThanOrEqual(70);
    expect(out.gatesApplied).toEqual(["G5"]);
  });

  it("AC-SCORE-05.1 G2, G4 and G6 each cap at 70 and are listed when they lower the score", () => {
    expect(applyGates({ ...base, modelScore: 90, findings: [{ kind: "violation", severity: "major", quoteVerified: true, confidence: 0.9 }] }).gatesApplied).toEqual(["G2"]);
    expect(applyGates({ ...base, modelScore: 90, findings: [{ kind: "missing_evidence", severity: "major", quoteVerified: false, confidence: 0.9 }] }).gatesApplied).toEqual(["G4"]);
    expect(applyGates({ ...base, modelScore: 90, uncertainty: "high" }).gatesApplied).toEqual(["G6"]);
    expect(applyGates({ ...base, modelScore: 90, unreadableAreas: 1 }).finalScore).toBe(70);
    expect(applyGates({ ...base, checkType: "logo", modelScore: 90, unnamedMark: true }).finalScore).toBe(70);
  });

  it("AC-SCORE-05.2 a score the gates do not touch is kept, with no gate listed", () => {
    expect(applyGates({ ...base, modelScore: 88 })).toEqual({ modelScore: 88, finalScore: 88, band: "pass", gatesApplied: [] });
  });
});

describe("suspected injection (FR-SCORE-14)", () => {
  it("AC-SCORE-14.2 suspected_injection = true and raw score 100: band at most REVIEW and G7", () => {
    const out = applyGates({ ...base, modelScore: 100, suspectedInjection: true });
    expect(out.band).not.toBe("pass");
    expect(out.gatesApplied).toContain("G7");
  });
});
