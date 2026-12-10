import { expect, it, vi } from "vitest";
import { flagDraftMismatches } from "../../../../../packages/domain/src/rules/extraction.js";
import { createGuidelineModelExtractor, extractGuidelineRange } from "./model-extractor.js";

it("AC-RULE-03.1 reuses the PDF across ranges and keeps a mismatched draft flagged", async () => {
  const source = "Document excerpt: allow 8 mm of empty space.";
  const pages = Array<string>(6).fill(source);
  const uploadFile = vi.fn(async () => ({ uri: "https://example.com/files/guideline" }));
  const generate = vi.fn()
    .mockResolvedValueOnce({ json: { rules: [{ code: "QA-01", title: "Margin", page: 1, standardText: "ALLOW 8 mm of empty space." }] } })
    .mockResolvedValueOnce({ json: { rules: [{ code: "QA-02", title: "Missing", page: 6, standardText: "Allow 12 mm." }] } });
  const extractor = createGuidelineModelExtractor({ uploadFile, generate });
  const openPdf = async () => ({ body: new Blob(["%PDF-"]).stream(), sizeBytes: 5, mimeType: "application/pdf" as const });
  const candidates = await extractor(openPdf, pages);
  expect(uploadFile).toHaveBeenCalledTimes(1);
  expect(generate).toHaveBeenCalledTimes(2);
  for (const [request] of generate.mock.calls) {
    expect(request.system).not.toContain(source);
    expect(request.parts).toContainEqual({ kind: "file", uri: "https://example.com/files/guideline", mimeType: "application/pdf" });
    const schemaText = JSON.stringify(request.responseSchema);
    expect(schemaText).not.toContain('"minLength"');
    expect(schemaText).not.toContain('"maxLength"');
    expect(schemaText).not.toContain('"minimum"');
    expect(schemaText).not.toContain('"maxItems"');
  }
  expect(flagDraftMismatches(candidates, pages).map(({ page, textMismatchFlag }) => [page, textMismatchFlag]))
    .toEqual([[1, false], [6, true]]);
});

it("AC-RULE-03.2 keeps in-range rules and drops out-of-range TOC spillover instead of failing the chunk", async () => {
  const generate = vi.fn(async () => ({
    json: {
      rules: [
        { code: "1.1", title: "Scope", page: 3, standardText: "The Guidelines apply to all financial institutions." },
        { code: "4.1", title: "TOC spillover", page: 9, standardText: "Deferred to later range." },
      ],
    },
  }));
  const drafts = await extractGuidelineRange(generate, "https://example.com/files/g", 1, 5);
  expect(drafts.map((d) => [d.code, d.page])).toEqual([["1.1", 3]]);
});
