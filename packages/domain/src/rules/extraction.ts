export interface ExtractedDraft {
  code: string;
  title: string;
  page: number;
  standardText: string;
  howToCheck: string;
  testCase: string;
}

function normalize(text: string | undefined) {
  return (text ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();
}

function section(text: string, from: string, to: string) {
  const start = text.indexOf(from);
  if (start < 0) return "";
  const end = text.indexOf(to, start + from.length);
  return normalize(text.slice(start + from.length, end < 0 ? undefined : end));
}

export function parseNfBgPages(pageTexts: readonly string[]): ExtractedDraft[] {
  const rules: ExtractedDraft[] = [];
  for (const [index, raw] of pageTexts.entries()) {
    const text = raw.normalize("NFC");
    const header = /(NF-[A-Z]{2}-\d{2})\s*\/\s*([^\n]+)\n+\s*([^\n]+)/u.exec(text);
    if (!header?.[1] || !header[3]) continue;
    const last = text.includes("CA KIỂM THỬ") ? "CA KIỂM THỬ" : "GHI KẾT QUẢ";
    const standardText = section(text, "QUY CHUẨN", "CÁCH KIỂM");
    const howToCheck = section(text, "CÁCH KIỂM", last);
    const testCase = section(text, last, "PROJECT I /");
    if (!standardText || !howToCheck || !testCase) continue;
    rules.push({ code: header[1], title: normalize(header[3]), page: index + 1, standardText, howToCheck, testCase });
  }
  return rules;
}

export function flagDraftMismatches<T extends Pick<ExtractedDraft, "page" | "standardText">>(drafts: readonly T[], pageTexts: readonly string[]) {
  return drafts.map((draft) => {
    const source = normalize(pageTexts[draft.page - 1]).toLowerCase();
    const quote = normalize(draft.standardText).toLowerCase();
    return { ...draft, textMismatchFlag: quote.length === 0 || !source.includes(quote) };
  });
}
