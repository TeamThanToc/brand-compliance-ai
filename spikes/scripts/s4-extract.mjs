// S4: rule extraction from NF-BG v1.0.
// Step A (no key needed): read page text with pdf.js, the same library the browser will use, and parse the fixed
//   page template (code -> QUY CHUẨN -> CÁCH KIỂM -> CA KIỂM THỬ). This gives the reference answer for every rule.
// Step B (needs GEMINI_API_KEY): ask the model to extract the same rules from the page text and score it against step A.
// Usage: node --env-file=.env scripts/s4-extract.mjs [--llm] [--batch 8] [--pace 6]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PROJECT_DIR, arg, save, sleep } from "./lib.mjs";

const PDF = join(PROJECT_DIR, "Sample_Brand_Nera_Finance_Guidlines_and_Compliance.pdf");
const norm = (s) => (s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

// ---------- Step A: pdf.js text + template parser ----------
const doc = await getDocument({ data: new Uint8Array(readFileSync(PDF)), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
const pages = [];
for (let p = 1; p <= doc.numPages; p++) {
  const content = await (await doc.getPage(p)).getTextContent();
  pages.push(content.items.map((it) => it.str + (it.hasEOL ? "\n" : "")).join("").normalize("NFC"));
}

function between(text, from, to) {
  const a = text.indexOf(from);
  if (a < 0) return null;
  const b = to ? text.indexOf(to, a + from.length) : -1;
  return norm(text.slice(a + from.length, b < 0 ? undefined : b));
}

const parsed = [];
pages.forEach((text, i) => {
  const m = text.match(/(NF-[A-Z]{2}-\d{2})\s*\/\s*([^\n]+)\n+\s*([^\n]+)/);
  if (!m || !text.includes("QUY CHUẨN")) return;
  // Rule pages end with "CA KIỂM THỬ" (test case); the RF reference pages use "GHI KẾT QUẢ" (how to record) instead.
  const last = text.includes("CA KIỂM THỬ") ? "CA KIỂM THỬ" : "GHI KẾT QUẢ";
  parsed.push({
    code: m[1],
    chapter: norm(m[2]),
    title: norm(m[3]),
    page: i + 1,
    standard_text: between(text, "QUY CHUẨN", "CÁCH KIỂM"),
    how_to_check: between(text, "CÁCH KIỂM", last),
    test_case: between(text, last, "PROJECT I /"),
    last_section: last,
  });
});
const incomplete = parsed.filter((r) => !r.standard_text || !r.how_to_check || !r.test_case);
const codes = new Set(parsed.map((r) => r.code));
console.log(`Step A (pdf.js + template): ${doc.numPages} pages, ${parsed.length} rule pages, ${codes.size} distinct codes, ${incomplete.length} with a missing section`);
for (const r of incomplete) console.log(`  incomplete: ${r.code} p${r.page}`);
console.log(`  example: ${JSON.stringify(parsed.find((r) => r.code === "NF-LG-09"), null, 1)}`);
save("s4-rules-parsed", { source: "NF-BG v1.0", method: "pdf.js getTextContent + template parser", pages: doc.numPages, rules: parsed });

// ---------- Step B: model extraction scored against step A ----------
if (!process.argv.includes("--llm")) {
  console.log("\nStep B skipped (add --llm and GEMINI_API_KEY to score model extraction).");
  process.exit(0);
}
const { generate, model } = await import("./gemini.mjs");

function similarity(a, b) {
  a = norm(a).toLowerCase(); b = norm(b).toLowerCase();
  if (!a.length && !b.length) return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

const batch = Number(arg("batch", "8"));
const paceS = Number(arg("pace", "6"));
const schema = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: { code: { type: "STRING" }, page: { type: "INTEGER" }, title: { type: "STRING" }, standard_text: { type: "STRING" }, how_to_check: { type: "STRING" }, test_case: { type: "STRING" } },
    required: ["code", "page", "standard_text"],
  },
};
const extracted = [];
const calls = [];
for (let s = 0; s < pages.length; s += batch) {
  const chunk = pages.slice(s, s + batch).map((t, k) => `=== PAGE ${s + k + 1} ===\n${t}`).join("\n");
  const r = await generate({
    contents: [{ role: "user", parts: [{ text: `Below is the text of some pages of a brand guideline (Vietnamese). Extract every rule. For each rule return its code as printed, the page number from the PAGE marker, its title, and the text of the sections "QUY CHUẨN" (standard_text), "CÁCH KIỂM" (how_to_check) and "CA KIỂM THỬ" (test_case). Copy text exactly as written: do not translate, summarise or fix it. Pages without a rule code produce nothing.\n\n${chunk}` }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0 },
  });
  calls.push({ pages: `${s + 1}-${Math.min(s + batch, pages.length)}`, ok: r.ok, ms: r.ms, attempt: r.attempt, tokens: r.json?.usageMetadata, error: r.error });
  console.log(`pages ${s + 1}-${Math.min(s + batch, pages.length)}: ${r.ok ? "OK" : `HTTP ${r.status} ${r.error}`} in ${r.ms} ms`);
  if (r.ok) { try { extracted.push(...JSON.parse(r.text)); } catch { console.log("  invalid JSON"); } }
  await sleep(paceS * 1000);
}

const PICKED = ["NF-LG-01", "NF-LG-05", "NF-LG-09", "NF-LG-12", "NF-VI-01", "NF-VI-04", "NF-VI-08", "NF-VI-11", "NF-CH-02", "NF-CH-06", "NF-CH-10", "NF-CH-13", "NF-AD-02", "NF-AD-03", "NF-AD-05", "NF-AD-07", "NF-AD-11", "NF-OP-02", "NF-OP-05", "NF-RF-03"];
const byCode = new Map(extracted.map((r) => [r.code?.trim(), r]));
const scored = parsed.map((ref) => {
  const got = byCode.get(ref.code);
  const sim = got ? similarity(got.standard_text, ref.standard_text) : 0;
  return { code: ref.code, found: !!got, pageOk: got?.page === ref.page, standardSim: Number(sim.toFixed(3)), how: got ? Number(similarity(got.how_to_check, ref.how_to_check).toFixed(3)) : 0, ok: !!got && got.page === ref.page && sim >= 0.9 };
});
const invented = extracted.filter((r) => !codes.has(r.code?.trim())).map((r) => r.code);
const picked = scored.filter((r) => PICKED.includes(r.code));
const pickedOk = picked.filter((r) => r.ok).length;
const allOk = scored.filter((r) => r.ok).length;
for (const r of scored.filter((r) => !r.ok)) console.log(`  miss: ${JSON.stringify(r)}`);
const verdict = pickedOk / PICKED.length >= 0.9 ? "PASS" : "FAIL";
console.log(`\nS4 ${verdict} (${model()}): hand-picked ${pickedOk}/${PICKED.length}; all rules ${allOk}/${parsed.length} with right code, page and standard text (similarity >= 0.9); invented codes: ${invented.length ? invented.join(", ") : "none"}`);
save(`s4-llm-${model()}-${new Date().toISOString().slice(0, 10)}`, { model: model(), batch, calls, pickedOk, picked: PICKED.length, allOk, total: parsed.length, invented, scored, verdict });
