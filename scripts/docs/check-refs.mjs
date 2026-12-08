// Cross-document reference check for Project_Docs.
// Usage: node scripts/docs/check-refs.mjs [Project_Docs path]
// Checks: FR/AC/UC/NFR/SCR/P-/D- references resolve; ADR numbers exist in PO-PM_ADR.md;
// API error codes used in module files are listed in SRS §1.5; no gendered pronouns in Stage 3+ files;
// and, once UX-UI.md exists, every use case has a screen and every screen names a use case.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = process.argv[2] || path.resolve(here, "../../Project_Docs");
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".md")) files.push(p);
  }
};
walk(docs);
const text = Object.fromEntries(files.map((f) => [path.relative(docs, f).replace(/\\/g, "/"), fs.readFileSync(f, "utf8")]));
const mods = Object.entries(text).filter(([f]) => f.startsWith("Modules/"));

const defFR = new Set();
const defAC = new Set();
for (const [, t] of mods) {
  for (const m of t.matchAll(/^#{2,3} (FR-[A-Z]+-\d+)/gm)) defFR.add(m[1]);
  for (const m of t.matchAll(/^- \*\*(AC-[A-Z]+-\d+\.\d+)\*\*/gm)) defAC.add(m[1]);
}
const uc = new Set([...text["UseCase.md"].matchAll(/^## (UC-\d+)/gm)].map((m) => m[1]));
const srs = text["SRS.md"];
const nfr = new Set([...srs.matchAll(/^\| (NFR-[A-Z0-9]+-\d+) \|/gm)].map((m) => m[1]));
const pd = new Set([...srs.matchAll(/^\| ([PD]-\d+) \|/gm)].map((m) => m[1]));
const errs = new Set([...srs.matchAll(/^\| `([A-Z_]+)` \| \d{3} \|/gm)].map((m) => m[1]));
const adrs = new Set([...text["PO-PM_ADR.md"].matchAll(/^\| (ADR-\d{3}) \|/gm)].map((m) => m[1]));
const ux = text["UX-UI.md"];
const scr = new Set(ux ? [...ux.matchAll(/^#{2,4} (SCR-\d+)/gm)].map((m) => m[1]) : []);

const problems = [];
const expand = (t, prefix) => {
  const out = new Set();
  // Only FR references are expanded, so the pattern is a literal.
  if (prefix !== "FR") throw new Error(`expand: only FR references are supported, not ${prefix}`);
  const re = /(?<![A-Z])FR-([A-Z]+)-(\d+)((?:\s*(?:,|…|\.\.\.)\s*\d+)*)/g;
  for (const m of t.matchAll(re)) {
    const g = m[1];
    out.add(`${prefix}-${g}-${m[2]}`);
    let prev = +m[2];
    for (const r of m[3].matchAll(/(,|…|\.\.\.)\s*(\d+)/g)) {
      const n = +r[2];
      if (r[1] === ",") out.add(`${prefix}-${g}-${String(n).padStart(2, "0")}`);
      else for (let i = prev + 1; i <= n; i++) out.add(`${prefix}-${g}-${String(i).padStart(2, "0")}`);
      prev = n;
    }
  }
  return out;
};
for (const [f, t] of Object.entries(text)) {
  for (const fr of expand(t, "FR")) if (!defFR.has(fr)) problems.push(`${f}: unknown ${fr}`);
  for (const m of t.matchAll(/AC-[A-Z]+-\d+\.\d+/g)) if (!defAC.has(m[0])) problems.push(`${f}: unknown ${m[0]}`);
  for (const m of t.matchAll(/UC-\d+/g)) if (!uc.has(m[0])) problems.push(`${f}: unknown ${m[0]}`);
  for (const m of t.matchAll(/NFR-[A-Z0-9]+-\d+/g)) if (!nfr.has(m[0])) problems.push(`${f}: unknown ${m[0]}`);
  for (const m of t.matchAll(/ADR-(\d{3})/g)) if (!adrs.has(m[0])) problems.push(`${f}: unknown ${m[0]}`);
  for (const m of t.matchAll(/SCR-\d+/g)) if (ux && !scr.has(m[0])) problems.push(`${f}: unknown ${m[0]}`);
}
for (const [f, t] of mods) {
  for (const m of t.matchAll(/`([A-Z][A-Z_]{4,})`/g)) {
    if (/^(LLM|AI)_/.test(m[1])) continue; // configuration names, not error codes
    if (!errs.has(m[1])) problems.push(`${f}: error code ${m[1]} not in SRS §1.5`);
  }
}
for (const [f, t] of [...mods, ["SRS.md", srs]]) {
  for (const m of t.matchAll(/\b([PD]-\d{2})\b/g)) if (!pd.has(m[1])) problems.push(`${f}: unknown ${m[1]}`);
}
const people = ["SRS.md", "UseCase.md", "AC.md", "UX-UI.md", ...mods.map(([f]) => f)];
for (const f of people) {
  if (!text[f]) continue;
  for (const m of text[f].matchAll(/\b(he|she|his|her|him|hers|himself|herself)\b/gi)) problems.push(`${f}: gendered pronoun "${m[0]}"`);
}
if (ux) {
  for (const u of uc) if (!ux.includes(u)) problems.push(`UX-UI.md: ${u} has no screen or flow`);
  for (const part of ux.split(/^#{2,4} (?=SCR-\d+)/m).slice(1)) {
    const id = part.match(/^SCR-\d+/)[0];
    if (!/UC-\d+/.test(part)) problems.push(`UX-UI.md: ${id} names no use case`);
  }
}
console.log(`FR ${defFR.size}, AC ${defAC.size}, UC ${uc.size}, NFR ${nfr.size}, ADR ${adrs.size}, P/D ${pd.size}, error codes ${errs.size}, screens ${scr.size}`);
if (problems.length) { console.log([...new Set(problems)].join("\n")); process.exitCode = 1; }
else console.log("No problems");
