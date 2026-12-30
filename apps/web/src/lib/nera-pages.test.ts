import { describe, expect, it } from "vitest";
import { inspectPages, neraApplies } from "./nera";

const page = (logoWidth: number) => {
  const data = new Uint8ClampedArray(1200 * 300 * 4).fill(255);
  for (let y = 30; y < 60; y++) for (let x = 40; x < 40 + logoWidth; x++) data.set([16, 35, 57], 4 * (1200 * y + x));
  return { data, width: 1200, height: 300 };
};

describe("FR-SCORE-05 Nera preflight", () => {
  it("is chosen by the rule pack and channel, never by a campaign name", () => {
    expect(neraApplies([{ code: "NF-PACK-SG-DIGITAL" }], "social")).toBe(true);
    expect(neraApplies([{ code: "NF-PACK-SG-DIGITAL" }], "web")).toBe(true);
    expect(neraApplies([{ code: "NF-PACK-SG-DIGITAL" }], "print")).toBe(false);
    expect(neraApplies([{ code: "OTHER-PACK" }], "social")).toBe(false);
    expect(neraApplies(undefined, "social")).toBe(false);
  });

  it("measures every page and names the page of a finding", () => {
    const alerts = inspectPages([page(170), page(150)], 1200);
    expect(alerts.filter((a) => a.rule === "NF-LG-04").map((a) => [a.page, a.band])).toEqual([[2, "fail"]]);
  });

  it("asks for a review of a page it could not read", () => {
    const alerts = inspectPages([page(170), null], 1200);
    expect(alerts.some((a) => a.page === 2 && a.band === "review")).toBe(true);
  });

  it("asks for a review when there is no page at all", () => {
    expect(inspectPages([], 360)[0]?.band).toBe("review");
  });
});
