// Owner: M2 (Ownership.md). Quote verification against the rule catalogue (FR-SCORE-04, AI-ML.md §4.3).
// A quote that fails can never cause a FAIL: G1 needs a verified quote.

/** Minimum quote length after normalisation. */
export const MIN_QUOTE_LENGTH = 15;
/** Similarity threshold, configurable (`QUOTE_SIMILARITY`), set from spike S4. */
export const DEFAULT_QUOTE_SIMILARITY = 0.9;

/** Unicode NFC, whitespace collapsed to one space and trimmed, lower case. */
export function normaliseText(s: string): string {
  return s.normalize("NFC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("und");
}

/**
 * How closely `quote` matches the best-matching stretch of `text`: 1 − (edit distance to the closest
 * substring of `text`) / quote length, in 0..1. Both are normalised first. An exact excerpt scores 1.
 */
export function quoteSimilarity(quote: string, text: string): number {
  const q = Array.from(normaliseText(quote));
  const t = Array.from(normaliseText(text));
  if (q.length === 0) return 0;
  if (t.join("").includes(q.join(""))) return 1;
  // Approximate substring matching (Sellers): row 0 is all zeros so a match may start anywhere in `text`.
  let prev = new Array<number>(t.length + 1).fill(0);
  for (let i = 1; i <= q.length; i++) {
    const cur = new Array<number>(t.length + 1);
    cur[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = q[i - 1] === t[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  const best = Math.min(...prev);
  return Math.max(0, 1 - best / q.length);
}

/**
 * True when the quote is at least 15 characters, cites a rule of the run's pack and matches that rule's
 * standard text with similarity ≥ threshold. `packRules` maps rule code → standard text.
 */
export function verifyQuote(input: {
  quote: string | null | undefined;
  ruleCode: string | null | undefined;
  packRules: ReadonlyMap<string, string>;
  threshold?: number;
}): boolean {
  const { quote, ruleCode } = input;
  if (!quote || !ruleCode) return false;
  const standard = input.packRules.get(ruleCode);
  if (standard === undefined) return false;
  if (Array.from(normaliseText(quote)).length < MIN_QUOTE_LENGTH) return false;
  return quoteSimilarity(quote, standard) >= (input.threshold ?? DEFAULT_QUOTE_SIMILARITY);
}
