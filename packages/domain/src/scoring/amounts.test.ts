// Owner: M2 (Ownership.md). One comparable form for the amounts in a text (ADR-072).
import { describe, expect, it } from "vitest";
import { amountKey, amountsOf, isProvable, printedKeysOf } from "./amounts.js";

const keys = (text: string) => amountsOf(text).map(amountKey).sort();

describe("FR-SCORE-05 amounts in the register and on the artwork (ADR-072)", () => {
  it("AC-SCORE-05.7 the same amount written in different ways has one key", () => {
    for (const text of ["S$10,000", "S$ 10,000.00", "SGD 10,000", "$10k", "10,000 dollars", "S$10 thousand"]) expect(keys(text)).toEqual(["money:10000"]);
    for (const text of ["3.20% p.a.", "3.2 per cent", "3.20 % per annum", "3.2pct"]) expect(keys(text)).toEqual(["percent:3.2"]);
    for (const text of ["six months", "6 months", "a 6-month term", "half a year", "fixed for 6 mths"]) expect(keys(text)).toEqual(["months:6"]);
    for (const text of ["one year", "12 months", "1-year"]) expect(keys(text)).toEqual(["months:12"]);
    for (const text of ["2 weeks", "14 days"]) expect(keys(text)).toEqual(["days:14"]);
    expect(keys("12 to 60 months")).toEqual(["months:12", "months:60"]);
    expect(keys("12–60 months")).toEqual(["months:12", "months:60"]);
    expect(keys("4,000 bonus miles")).toEqual(["number:4000"]);
  });

  it("AC-SCORE-05.7 amounts that differ keep different keys", () => {
    expect(keys("S$25 opening fee")).not.toEqual(keys("S$20 opening fee"));
    expect(keys("3.20% p.a.")).not.toEqual(keys("3.50% p.a."));
    expect(keys("30 days")).not.toEqual(keys("30 months"));
  });

  it("AC-SCORE-05.7 dates are not amounts", () => {
    for (const text of ["1–31 January 2027 SGT", "Apply 1-31 Jan 2027 (SGT).", "until 31 Mar", "by Jan 31, 2027", "31/01/2027", "2027-01-31T15:59:59Z", "in January 2027"]) expect(keys(text)).toEqual([]);
    expect(keys("S$3 monthly fee from 1 January 2027")).toEqual(["money:3"]);
  });

  it("AC-SCORE-05.8 zero and small plain numbers prove nothing, because words say the same", () => {
    const provable = (text: string) => amountsOf(text).filter(isProvable).length;
    expect(provable("S$0 setup fee")).toBe(0);
    expect(provable("first 3 purchases")).toBe(0);
    expect(provable("S$3 monthly fee")).toBe(1);
    expect(provable("4,000 miles")).toBe(1);
  });

  it("AC-SCORE-05.7 a number of months and the same number of monthly payments answer to each other", () => {
    const printed = (text: string) => [...printedKeysOf(text)];
    expect(printed("S$1,000 a month × 100 months")).toEqual(expect.arrayContaining(["number:100", "months:100", "money:1000"]));
    expect(printed("12 monthly instalments")).toEqual(expect.arrayContaining(["number:12", "months:12"]));
    expect(printed("Ten free transfers")).toContain("number:10");
    // Money and rates stay what they are: they never stand in for a plain number.
    expect(printed("S$100 cash back, 15% off")).not.toEqual(expect.arrayContaining(["number:100"]));
    expect(printed("15% off")).toEqual(["percent:15"]);
  });
});
