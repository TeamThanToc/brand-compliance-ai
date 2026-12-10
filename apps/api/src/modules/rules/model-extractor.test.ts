import { expect, it, vi } from "vitest";
import { flagDraftMismatches } from "../../../../../packages/domain/src/rules/extraction.js";
import { createGuidelineModelExtractor } from "./model-extractor.js";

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
