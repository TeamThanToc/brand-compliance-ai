// Owner: M2 (Ownership.md). Reads the amounts in a text (money, rates, lengths of time, other numbers) in one
// comparable form, so "six months", "6-month" and "half a year" are the same amount (ADR-072). Pure.

export type AmountUnit = "money" | "percent" | "months" | "days" | "number";

export interface Amount {
  unit: AmountUnit;
  value: number;
  /** As a person reads it: "S$25", "3.2%", "6 months". */
  label: string;
}

const WORDS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, eighteen: 18, twenty: 20, "twenty-four": 24, thirty: 30, "thirty-six": 36, sixty: 60, ninety: 90,
};
const SCALE: Readonly<Record<string, number>> = { k: 1e3, thousand: 1e3, m: 1e6, mil: 1e6, million: 1e6 };
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const NUM = "\\d[\\d,]*(?:\\.\\d+)?";
const TIME = "(days?|weeks?|wks?|months?|mths?|mos?|years?|yrs?)";

/** Dates are compared by people, not as amounts: "1–31 January 2027", "31 Jan", "Jan 31, 2027", "31/01/2027", "2027". */
const DATES = [
  /\b\d{4}-\d{2}-\d{2}(?:t[\d:.]+z?)?\b/gu,
  /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/gu,
  new RegExp(`\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s*(?:-|to|and)\\s*)?\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?:\\s+\\d{4})?\\b`, "gu"),
  new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s*-\\s*\\d{1,2})?(?:,?\\s+\\d{4})?\\b`, "gu"),
  /\b(?:19|20)\d{2}\b/gu,
];

const MONEY = new RegExp(`(?:s\\$|sgd|us\\$|usd|\\$)\\s*(${NUM})\\s*(k|m|mil|million|thousand)?\\b|\\b(${NUM})\\s*(k|m|mil|million|thousand)?\\s*(?:dollars?|sgd)\\b`, "gu");
const PERCENT = new RegExp(`(${NUM})\\s*(?:%|per\\s?cent\\b|pct\\b)`, "gu");
const RANGE = new RegExp(`\\b(${NUM})\\s*(?:-|to)\\s*(?=${NUM}[\\s-]*${TIME}\\b)`, "gu");
const DURATION = new RegExp(`\\b(${NUM})[\\s-]*${TIME}\\b`, "gu");
const NUMBER = new RegExp(`(?<![\\d.,])${NUM}`, "gu");

const toNumber = (s: string) => Number(s.replace(/,/gu, ""));

function timeAmount(value: number, unit: string): Amount {
  if (/^(?:d|w)/u.test(unit)) {
    const days = unit.startsWith("w") ? value * 7 : value;
    return { unit: "days", value: days, label: `${days} day${days === 1 ? "" : "s"}` };
  }
  const months = unit.startsWith("y") ? value * 12 : value;
  return { unit: "months", value: months, label: `${months} month${months === 1 ? "" : "s"}` };
}

/** Every amount in `text`, each one once. Dates are left out. */
export function amountsOf(text: string): Amount[] {
  let rest = text.normalize("NFKC").toLowerCase().replace(/[‐-―−]/gu, "-").replace(/\bhalf(?:\s+a|-)\s*year\b/gu, "6 months");
  rest = rest.replace(new RegExp(`\\b(${Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|")})(?=[\\s-]+${TIME}\\b)`, "gu"), (w) => String(WORDS[w]));
  for (const d of DATES) rest = rest.replace(d, " ");

  const found: Amount[] = [];
  const take = (re: RegExp, read: (m: RegExpMatchArray) => Amount) => {
    for (const m of rest.matchAll(re)) found.push(read(m));
    rest = rest.replace(re, " ");
  };
  take(MONEY, (m) => {
    const value = toNumber((m[1] ?? m[3])!) * (SCALE[m[2] ?? m[4] ?? ""] ?? 1);
    return { unit: "money", value, label: `S$${value.toLocaleString("en", { maximumFractionDigits: 2 })}` };
  });
  take(PERCENT, (m) => ({ unit: "percent", value: toNumber(m[1]!), label: `${toNumber(m[1]!)}%` }));
  // "12 to 60 months": the first number has the unit of the second.
  for (const m of rest.matchAll(RANGE)) found.push(timeAmount(toNumber(m[1]!), new RegExp(`^${NUM}[\\s-]*${TIME}`, "u").exec(rest.slice(m.index + m[0].length))![1]!));
  rest = rest.replace(RANGE, " ");
  take(DURATION, (m) => timeAmount(toNumber(m[1]!), m[2]!));
  take(NUMBER, (m) => ({ unit: "number", value: toNumber(m[0]), label: m[0].replace(/,$/u, "") }));

  const seen = new Set<string>();
  return found.filter((a) => Number.isFinite(a.value) && !seen.has(amountKey(a)) && seen.add(amountKey(a)));
}

export const amountKey = (a: Amount) => `${a.unit}:${a.value}`;

const EVERY: Readonly<Record<string, string>> = { daily: "days", weekly: "weeks", monthly: "months", yearly: "years", annual: "years" };
const PAYMENTS = new RegExp(`\\b(${NUM})[\\s-]+(${Object.keys(EVERY).join("|")})\\b`, "gu");

/**
 * The keys that a printed text answers to, for asking whether an amount is absent. Wider than amountsOf, because
 * people write one fact in two ways: "100 months" and "100 monthly contributions", "ten transfers" and "10 transfers".
 */
export function printedKeysOf(text: string): Set<string> {
  const keys = new Set(amountsOf(text).map(amountKey));
  const plain = text.normalize("NFKC").toLowerCase().replace(/[‐-―−]/gu, "-")
    .replace(new RegExp(`\\b(${Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|")})\\b`, "gu"), (w) => String(WORDS[w]));
  for (const m of plain.matchAll(DURATION)) keys.add(`number:${toNumber(m[1]!)}`);
  for (const m of plain.matchAll(PAYMENTS)) keys.add(amountKey(timeAmount(toNumber(m[1]!), EVERY[m[2]!]!)));
  for (const a of amountsOf(plain)) keys.add(amountKey(a));
  return keys;
}

/**
 * Whether its absence can be proved by reading numbers. Zero is also written "free" or "no fee", and small plain
 * numbers are often spelled out, so code never concludes from those.
 */
export const isProvable = (a: Amount) => a.value > 0 && (a.unit !== "number" || a.value >= 10);
