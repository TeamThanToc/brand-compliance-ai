import { expect, it } from "vitest";
import { inspectNera, contrast } from "./nera";
it("measures inclusive edges in display pixels; equality is allowed", () => {
  for (const size of [159,160,161]) {
    const data = new Uint8ClampedArray(1200*300*4).fill(255);
    for(let y=30;y<60;y++) for(let x=40;x<40+size;x++) data.set([16,35,57],4*(1200*y+x));
    expect(inspectNera({data,width:1200,height:300},1200).some(f=>f.rule==="NF-LG-04")).toBe(size<160);
  }
});
it("measures WCAG luminance",()=>{
  expect(contrast([255,255,255],[169,231,74])).toBeCloseTo(1.48,1);
  expect(contrast([0,0,0],[255,255,255])).toBeCloseTo(21);
});
it("does not interpret blank pages as compliant",()=>{
  expect(inspectNera({data:new Uint8ClampedArray(40000).fill(255),width:100,height:100},360)[0]?.band).toBe("review");
});
it("keeps AI failures and flags incomplete offer evidence", async()=>{
  const {combinedBand,disclosureAlerts}=await import("./nera");
  const pages=disclosureAlerts({intent:"product_offer",pageCount:3},1);
  expect(combinedBand("pass",pages,"mas")).toBe("REVIEW");
  expect(combinedBand("fail",pages,"brand")).toBe("FAIL");
  expect(combinedBand("pass",pages,"logo")).toBe("PASS");
  expect(combinedBand("pass",disclosureAlerts({intent:"product_offer",pageCount:1},0),"mas")).toBe("REVIEW");
  expect(combinedBand(undefined,[],"logo")).toBe("Pending");
  expect(combinedBand("pass",[],"logo",false,true)).toBe("REVIEW");
});
