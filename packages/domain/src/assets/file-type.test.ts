import { describe, expect, it } from "vitest";
import { nameMatchesType } from "./file-type.js";

describe("FR-ASSET-01 file name against file contents", () => {
  it("AC-ASSET-01.2 a name that says another type than the contents does not match", () => {
    expect(nameMatchesType("poster.png", "application/pdf")).toBe(false);
    expect(nameMatchesType("terms.PDF", "image/jpeg")).toBe(false);
    expect(nameMatchesType("photo.jpg", "image/png")).toBe(false);
  });

  it("AC-ASSET-01.2 the usual names match, in any case; a name without a known extension says nothing", () => {
    expect(nameMatchesType("Poster.PNG", "image/png")).toBe(true);
    expect(nameMatchesType("photo.jpeg", "image/jpeg")).toBe(true);
    expect(nameMatchesType("v1.2 final.pdf", "application/pdf")).toBe(true);
    expect(nameMatchesType("poster", "image/png")).toBe(true);
    expect(nameMatchesType("poster.v2", "image/png")).toBe(true);
  });
});
