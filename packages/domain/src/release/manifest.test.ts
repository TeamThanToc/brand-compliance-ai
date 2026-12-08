// Owner: M4 (Ownership.md). Unit tests of the manifest and the export package (FR-REL-04, FR-REL-05).
import { ReleaseManifestSchema } from "@bcai/contracts";
import { describe, expect, it } from "vitest";
import { buildManifest, exportFiles, provisionalFinalBands, renderSummaryHtml, safeFileName, type ManifestFacts } from "./manifest.js";
import { sgtStamp } from "./gates.js";

const HASH = "f".repeat(64);

function manifestFacts(extra: Partial<ManifestFacts> = {}): ManifestFacts {
  return {
    releaseId: "rel-1",
    displayId: "REL-021",
    campaign: { id: "cmp-q1", name: "Q1 savings" },
    asset: { displayId: "AS-101", name: "Q1 standee" },
    version: { versionNo: 3, sha256: HASH, mime: "application/pdf", sizeBytes: 482113 },
    approval: { id: "dec-2", displayId: "APR-013", checkerName: "Dung Tran" },
    packsPerCheck: { logo: "NF-PACK-SG-PRINT@1.0.0", brand: "NF-PACK-SG-PRINT@1.0.0", mas: "NF-PACK-SG-PRINT@1.0.0" },
    modelsAndPrompts: [
      { checkType: "mas", modelId: "gemini-flash", promptVersion: "mas-3" },
      { checkType: "logo", modelId: "gemini-flash", promptVersion: "logo-2" },
    ],
    finalBands: { logo: "pass", brand: "review", mas: "pass", overall: "review" },
    releasedBy: { id: "usr-an", name: "An Ng" },
    releasedAt: "2026-12-07T04:00:00.000Z",
    ...extra,
  };
}

describe("FR-REL-04 manifest", () => {
  it("fills every field of the contract, with the version's hash and Singapore time", () => {
    const m = buildManifest(manifestFacts());
    expect(ReleaseManifestSchema.safeParse(m).success).toBe(true);
    expect(m).toMatchObject({ fileSha256: HASH, releasedAtUtc: "2026-12-07T04:00:00.000Z", releasedAtSgt: "2026-12-07 12:00:00 SGT", approvalDisplayId: "APR-013" });
    expect(m.modelsAndPrompts.map((x) => x.checkType)).toEqual(["logo", "mas"]);
  });

  it("marks a check that never ran with a dash and refuses an incomplete manifest", () => {
    expect(buildManifest(manifestFacts({ packsPerCheck: { logo: "NF-PACK-SG-PRINT@1.0.0" } })).packsPerCheck).toEqual({ logo: "NF-PACK-SG-PRINT@1.0.0", brand: "—", mas: "—" });
    expect(() => buildManifest(manifestFacts({ version: { versionNo: 3, sha256: "nothex", mime: "application/pdf", sizeBytes: 1 } }))).toThrow();
    expect(() => buildManifest(manifestFacts({ displayId: "R-1" }))).toThrow();
  });

  it("formats Singapore stamps across midnight", () => {
    expect(sgtStamp("2026-12-31T16:30:05.000Z")).toBe("2027-01-01 00:30:05 SGT");
  });
});

describe("FR-REL-04 final bands (stub until FR-SCORE-07)", () => {
  it("uses the latest override, else the latest result, N/A for N/A runs, and the lowest scored band overall", () => {
    const bands = provisionalFinalBands({
      results: [
        { checkType: "logo", band: "fail", at: "2026-12-01T01:00:00Z" },
        { checkType: "brand", band: "review", at: "2026-12-01T01:00:00Z" },
        { checkType: "brand", band: "pass", at: "2026-12-01T02:00:00Z" },
      ],
      overrides: [{ checkType: "logo", toBand: "pass", at: "2026-12-01T03:00:00Z" }],
      naChecks: ["mas"],
    });
    expect(bands).toEqual({ logo: "pass", brand: "pass", mas: "na", overall: "pass" });
    expect(provisionalFinalBands({ results: [{ checkType: "logo", band: "review", at: "x" }], overrides: [], naChecks: [] }).overall).toBe("review");
    expect(provisionalFinalBands({ results: [], overrides: [], naChecks: ["logo", "brand", "mas"] }).overall).toBe("na");
  });
});

describe("FR-REL-05 export package", () => {
  it("puts the three files under exports/{release}/ with safe names", () => {
    expect(exportFiles("rel-1", "REL-021", "Q1 Standee (FINAL).PDF", "application/pdf")).toEqual({
      asset: { key: "exports/rel-1/q1-standee-final.pdf", fileName: "q1-standee-final.pdf", contentType: "application/pdf" },
      manifest: { key: "exports/rel-1/REL-021-manifest.json", fileName: "REL-021-manifest.json", contentType: "application/json" },
      summary: { key: "exports/rel-1/REL-021-summary.html", fileName: "REL-021-summary.html", contentType: "text/html; charset=utf-8" },
    });
    expect(safeFileName("../../etc/passwd")).toBe("etc-passwd");
    expect(safeFileName("???")).toBe("released-file");
  });

  it("writes a readable summary with the manifest and the decisions, escaping every value", () => {
    const m = buildManifest(manifestFacts({ asset: { displayId: "AS-101", name: "<script>alert(1)</script>" } }));
    const html = renderSummaryHtml(m, [
      { displayId: "DEC-7", kind: "override", actorName: "Dung Tran", at: "2026-12-01T03:00:00Z", checkType: "logo", toBand: "pass", comment: `Partner logo is allowed "per" A&B` },
      { displayId: "APR-013", kind: "approve", actorName: "Dung Tran", at: "2026-12-01T03:05:00Z", checkType: null, toBand: null, comment: null },
    ]);
    expect(html).toContain("REL-021 · AS-101 v3");
    expect(html).toContain(HASH);
    expect(html).toContain("2026-12-07 12:00:00 SGT");
    expect(html).toContain("APR-013 by Dung Tran");
    expect(html).toContain("logo → PASS");
    expect(html).toContain("Partner logo is allowed &quot;per&quot; A&amp;B");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
