// Owner: M2 (Ownership.md). The claim register against the artwork (ADR-072). The model only copies: the numbers
// printed on each page, the conditions in the register and where each one stands on the artwork, and the promises
// with their source. Code compares and concludes. A breach needs both: the model does not find the condition, and
// its amount is printed on no page. When only one of them says so, the Checker decides (REVIEW).
// Pure: which rules count comes from the run's pack, never from a campaign, product or file name.
import type { CheckType, RuleSeverity } from "@bcai/contracts";
import { amountKey, amountsOf, isProvable, printedKeysOf, type Amount } from "./amounts.js";
import { normaliseText } from "./quotes.js";
import type { ScoringRule } from "./runs.js";

export const CONDITION_KINDS = ["benefit", "fee", "cap", "minimum", "term", "early_exit", "eligibility", "validity", "how_to", "other"] as const;
export type ConditionKind = (typeof CONDITION_KINDS)[number];

/** One fact of the register (or a condition printed only on the artwork), as the model located it. */
export interface ExtractedCondition {
  source: "register" | "asset";
  sourceQuote: string;
  /** The fact in a few words, numbers as digits. */
  fact: string;
  kind: ConditionKind;
  artworkQuote: string | null;
  page: number | null;
  relation: "stated" | "missing" | "contradicted";
}

/** A benefit or result promised on the artwork, with the register entry that supports it. */
export interface ExtractedPromise {
  artworkQuote: string;
  page: number;
  registerQuote: string | null;
}

export interface Extraction {
  /** Every printed line that holds a number. */
  printedNumbers: readonly { page: number; text: string }[];
  conditions: readonly ExtractedCondition[];
  promises: readonly ExtractedPromise[];
}

/** A finding made by code: a breach cites the rule's own text, so its quote is verified by construction. */
export interface ComparedFinding {
  kind: "violation" | "manual_check" | "missing_evidence";
  ruleId: string;
  ruleCode: string;
  quote: string | null;
  quoteVerified: boolean;
  evidence: string;
  page: number;
  region: { x: number; y: number; width: number; height: number; label: string };
  severity: RuleSeverity;
  confidence: number;
  measured: true;
  /** The amounts that this breach says are printed nowhere, as keys. */
  missing?: readonly string[];
}

/** What the customer pays, gets at most, must put in or must wait for: leaving it out changes the offer. */
const OFFER_KINDS: ReadonlySet<ConditionKind> = new Set(["fee", "cap", "minimum", "term", "early_exit"]);
/** Also conditions, but usually said in words, so their absence is for a person to confirm. */
const WORDED_KINDS: ReadonlySet<ConditionKind> = new Set(["eligibility", "validity"]);

/** The rule each conclusion cites, first one in the pack counts. No such rule in the pack: no conclusion. */
const ABSENT_RULES: Partial<Record<CheckType, { term: readonly string[]; any: readonly string[] }>> = {
  mas: { term: ["FSG-03 Ex 2.1(a)", "FSG-03 §5.4"], any: ["FSG-03 §5.4"] },
};
const LATER_PAGE_RULES: Partial<Record<CheckType, readonly string[]>> = { mas: ["FSG-03 Ex 2.1(d)"], brand: ["NF-CH-03"] };
const SOURCE_RULES: Partial<Record<CheckType, readonly string[]>> = { mas: ["FSG-03 §5.4"], brand: ["NF-AD-02"] };

const MAX_PROMISE_FINDINGS = 10;
const MAX_QUOTE = 160;
const WHOLE_PAGE = { x: 0, y: 0, width: 1, height: 1, label: "Whole page" };

const short = (s: string) => {
  const t = s.replace(/\s+/gu, " ").trim();
  return t.length > MAX_QUOTE ? `${t.slice(0, MAX_QUOTE - 1)}…` : t;
};
const list = (amounts: readonly Amount[]) => amounts.map((a) => a.label).join(" and ");
const keysOf = (text: string) => new Set(amountsOf(text).map(amountKey));

/** Whether the register holds these words: the same text, or nearly all of its words (the model joins lines). */
function inRegister(quote: string, register: string): boolean {
  const q = normaliseText(quote);
  if (!q) return false;
  const text = normaliseText(register);
  if (text.includes(q)) return true;
  const words = q.match(/[\p{L}\p{N}$%.]+/gu) ?? [];
  const known = new Set(text.match(/[\p{L}\p{N}$%.]+/gu) ?? []);
  return words.length >= 3 && words.filter((w) => known.has(w)).length / words.length >= 0.8;
}

const registerText = (claims: readonly { text: string; limits?: string | null }[]) => claims.map((c) => [c.text, c.limits ?? ""].join("\n")).join("\n");
const unsourcedPromises = (promises: readonly ExtractedPromise[], register: string) => promises.filter((p) => !p.registerQuote || !inRegister(p.registerQuote, register));

/** The first page that makes the offer: conditions belong there or before it. */
function offerPageOf(extraction: Extraction): number | null {
  const pages = [
    ...extraction.promises.map((p) => p.page),
    ...extraction.conditions.flatMap((c) => (c.kind === "benefit" && c.relation !== "missing" && c.page !== null ? [c.page] : [])),
  ];
  return pages.length ? Math.min(...pages) : null;
}

/** Whether a text speaks about a condition: it names its amount, or most of its words. */
function speaksOf(text: string, c: ExtractedCondition): boolean {
  const amounts = amountsOf(c.fact).filter(isProvable);
  const keys = keysOf(text);
  if (amounts.length) return amounts.some((a) => keys.has(amountKey(a)));
  const wordsOf = (s: string) => normaliseText(s).match(/[\p{L}\p{N}]+/gu) ?? [];
  const known = new Set(wordsOf(text));
  const words = wordsOf(c.fact);
  return words.length >= 2 && words.filter((w) => known.has(w)).length / words.length >= 0.6;
}

/**
 * What a breach that the model reports itself counts as. Where the comparison has answered the question, its answer
 * counts, so the same artwork does not fail in one run and pass in the next:
 * - a promise that only lacks a source is missing evidence, unless the artwork prints conditions against it;
 * - a missing condition, or the place of the conditions on a carousel, is for the Checker when the comparison did
 *   not confirm a breach.
 * Every other breach stays one.
 */
export function settleModelBreach(
  finding: { ruleCode: string | null; artworkQuote: string | null; evidence: string; page: number },
  input: { checkType: CheckType; pageCount: number; claims: readonly { text: string; limits?: string | null }[]; extraction: Extraction },
  compared: readonly ComparedFinding[],
): "violation" | "manual_check" | "missing_evidence" {
  const { checkType, extraction } = input;
  const quote = normaliseText(finding.artworkQuote ?? "");
  const ownConditions = extraction.conditions.some((c) => c.source === "asset" && (OFFER_KINDS.has(c.kind) || WORDED_KINDS.has(c.kind)));
  const lacksSource = quote !== "" && !ownConditions && unsourcedPromises(extraction.promises, registerText(input.claims)).some((p) => {
    const promise = normaliseText(p.artworkQuote);
    return promise !== "" && (promise.includes(quote) || quote.includes(promise));
  });
  if (lacksSource) return "missing_evidence";
  if (compared.some((f) => f.kind === "violation")) return "violation";

  const isMissing = extraction.conditions.some((c) => c.source === "register" && c.relation !== "stated" && (OFFER_KINDS.has(c.kind) || WORDED_KINDS.has(c.kind)) && speaksOf(finding.evidence, c));
  const code = finding.ruleCode ?? "";
  const offerPage = offerPageOf(extraction);
  const placed = input.pageCount > 1 && offerPage !== null && (LATER_PAGE_RULES[checkType]?.includes(code) || (finding.page < offerPage && ABSENT_RULES[checkType]?.any.includes(code)));
  return isMissing || placed ? "manual_check" : "violation";
}

/**
 * Whether a breach the model reports itself says again what the comparison found: the same rule, and no amount but
 * the missing ones. The Checker then reads it once, in the words of the comparison.
 */
export function repeatsCompared(finding: { ruleCode: string | null; evidence: string }, compared: readonly ComparedFinding[]): boolean {
  const named = amountsOf(finding.evidence).filter(isProvable).map(amountKey);
  return named.length > 0 && compared.some((f) => f.ruleCode === finding.ruleCode && named.every((key) => f.missing?.includes(key)));
}

export function compareWithRegister(input: {
  checkType: CheckType;
  pageCount: number;
  caption: string | null;
  claims: readonly { text: string; limits?: string | null }[];
  /** The rules of this check that apply to the version. */
  rules: readonly ScoringRule[];
  extraction: Extraction;
}): ComparedFinding[] {
  const { checkType, extraction } = input;
  const pick = (codes: readonly string[] | undefined) => codes?.map((code) => input.rules.find((r) => r.checkType === checkType && r.code === code)).find(Boolean);
  const absentRule = pick(ABSENT_RULES[checkType]?.any);
  const termRule = pick(ABSENT_RULES[checkType]?.term);
  const laterRule = input.pageCount > 1 ? pick(LATER_PAGE_RULES[checkType]) : undefined;
  const sourceRule = pick(SOURCE_RULES[checkType]);

  const register = registerText(input.claims);
  const registerAmounts = amountsOf(register);
  const registerKeys = new Set(registerAmounts.map(amountKey));
  const captionKeys = printedKeysOf(input.caption ?? "");

  // What is printed on each page: the numbers the model copied, and the words it quoted from that page.
  const printed = new Map<number, Set<string>>();
  const print = (page: number | null, text: string | null) => {
    if (page === null || text === null || page < 1 || page > input.pageCount) return;
    const keys = printed.get(page) ?? new Set<string>();
    for (const k of printedKeysOf(text)) keys.add(k);
    printed.set(page, keys);
  };
  for (const n of extraction.printedNumbers) print(n.page, n.text);
  for (const c of extraction.conditions) print(c.page, c.artworkQuote);
  for (const p of extraction.promises) print(p.page, p.artworkQuote);
  const pages = [...printed.keys()].sort((a, b) => a - b);
  const firstPageWith = (amounts: readonly Amount[]) => pages.find((p) => amounts.every((a) => printed.get(p)!.has(amountKey(a)))) ?? null;
  const onArtwork = (a: Amount) => pages.some((p) => printed.get(p)!.has(amountKey(a)));

  const offerPage = offerPageOf(extraction);

  const findings: ComparedFinding[] = [];
  const base = (rule: ScoringRule, page: number) => ({ ruleId: rule.id, ruleCode: rule.code, severity: rule.severity, confidence: 1, measured: true as const, page, region: WHOLE_PAGE });
  const breach = (rule: ScoringRule, page: number, evidence: string, missing?: readonly Amount[]) => {
    findings.push({ ...base(rule, page), kind: "violation", quote: rule.standardText, quoteVerified: true, evidence: `Compared: ${evidence}`, ...(missing ? { missing: missing.map(amountKey) } : {}) });
  };
  const toConfirm: string[] = [];
  const laterToConfirm: string[] = [];

  for (const c of extraction.conditions) {
    const isCondition = OFFER_KINDS.has(c.kind) || WORDED_KINDS.has(c.kind);
    if (!isCondition && c.kind !== "benefit") continue;
    // An amount the model did not copy from the register proves nothing.
    const wanted = amountsOf(c.fact).filter((a) => isProvable(a) && (c.source === "asset" || registerKeys.has(amountKey(a))));
    const absent = wanted.filter((a) => !onArtwork(a));
    const says = `the register says "${short(c.sourceQuote)}"`;

    if (c.source === "register" && (c.relation !== "stated" || absent.length > 0)) {
      // A benefit the artwork leaves out misleads nobody.
      if (c.kind === "benefit" && c.relation === "missing") continue;
      const rule = c.kind === "term" ? termRule : absentRule;
      const provable = c.relation !== "stated" && !WORDED_KINDS.has(c.kind) && absent.length > 0;
      const captionOnly = absent.length > 0 && absent.every((a) => captionKeys.has(amountKey(a)));
      if (rule && provable && !captionOnly) {
        const instead = c.relation === "contradicted" && c.artworkQuote ? ` The artwork says "${short(c.artworkQuote)}".` : "";
        breach(rule, c.page ?? offerPage ?? 1, `${says}; ${list(absent)} is not printed on the artwork.${instead}`, absent);
      } else if (captionOnly) toConfirm.push(`${list(absent)} stands in the caption only (${says})`);
      else if (c.relation === "stated") toConfirm.push(`${list(absent)} is not printed on the artwork (${says})`);
      else if (c.relation === "contradicted") toConfirm.push(`the artwork may contradict it (${says})`);
      else toConfirm.push(`not found on the artwork (${says})`);
      continue;
    }

    if (!laterRule || !isCondition || offerPage === null || c.relation !== "stated") continue;
    const page = wanted.length ? firstPageWith(wanted) : c.page;
    if (page === null || page <= offerPage) continue;
    const where = `"${short(c.artworkQuote ?? c.fact)}" first stands on page ${page}, but page ${offerPage} already makes the offer`;
    if (OFFER_KINDS.has(c.kind) && wanted.length > 0 && c.page !== null && c.page > offerPage) breach(laterRule, offerPage, `${where}.`);
    else laterToConfirm.push(where);
  }

  // Amounts of the register that the model listed nowhere and the artwork does not show.
  const listed = new Set(extraction.conditions.flatMap((c) => [...keysOf(c.fact), ...keysOf(c.sourceQuote)]));
  const unlisted = registerAmounts.filter((a) => a.unit !== "number" && isProvable(a) && !listed.has(amountKey(a)) && !onArtwork(a));
  if (unlisted.length) toConfirm.push(`${list(unlisted)} of the register is not printed on the artwork`);

  const ask = (rule: ScoringRule | undefined, page: number, items: readonly string[]) => {
    if (!rule || items.length === 0) return;
    findings.push({ ...base(rule, page), kind: "manual_check", quote: null, quoteVerified: false, evidence: `Confirm on the artwork: ${items.join("; ")}.` });
  };
  ask(absentRule, offerPage ?? 1, toConfirm);
  ask(laterRule, offerPage ?? 1, laterToConfirm);

  if (sourceRule) {
    for (const p of unsourcedPromises(extraction.promises, register).slice(0, MAX_PROMISE_FINDINGS)) {
      findings.push({ ...base(sourceRule, Math.min(Math.max(1, p.page), input.pageCount)), kind: "missing_evidence", quote: null, quoteVerified: false, evidence: `No entry of the claim register supports "${short(p.artworkQuote)}".` });
    }
  }
  return findings;
}
