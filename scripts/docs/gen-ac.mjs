// Regenerates Project_Docs/AC.md from the acceptance-criteria lines in Project_Docs/Modules/*.md
// and the NFR tables in Project_Docs/SRS.md.
// Usage: node scripts/docs/gen-ac.mjs [--check] [Project_Docs path]
//   --check  exit 1 if AC.md differs from what would be generated (the gatekeeper runs this).
// AC line format in module files:  - **AC-XXX-NN.n** · <type> — Given …, when …, then ….
// FR heading format in module files: "## FR-XXX-NN Title" or "### FR-XXX-NN Title".
// Status is computed from test titles (Process.md S-05): a test whose title holds the AC code makes the row
// "Written" if it is skipped (.skip / .todo / .fixme) and "Passing" otherwise, because main only takes green
// merges. NFR statuses are kept from the current AC.md (they are measured by hand).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const check = args.includes("--check");
const docs = args.find((a) => !a.startsWith("--")) || path.resolve(here, "../../Project_Docs");
const repo = path.resolve(docs, "..");
const read = (p) => fs.readFileSync(path.join(docs, p), "utf8").replace(/\r\n/g, "\n");

const preferred = [
  "Asset_Versioning.md", "AI_Scoring.md", "Review.md", "Release.md",
  "Campaigns.md", "Access_and_Rules.md", "History_and_Notifications.md",
];
const found = fs.readdirSync(path.join(docs, "Modules")).filter((f) => f.endsWith(".md"));
const ordered = [...preferred.filter((f) => found.includes(f)), ...found.filter((f) => !preferred.includes(f)).sort()];
const modules = ordered.map((f) => {
  const h1 = (read(path.join("Modules", f)).match(/^# (.*)$/m) || [, f])[1];
  return [f, h1.replace(/^Module \d+ — /, "")];
});

// FR group → module folder of its owning slot (Ownership.md §3).
const slugs = {
  ASSET: "assets", SCORE: "scoring", REVIEW: "review", REL: "release",
  CAMP: "campaigns", AUTH: "auth", ROLE: "roles", RULE: "rules",
  HIST: "history", NOTIF: "notifications", OPS: "ops",
};
const slug = (g, num) => (g === "OPS" && num === "03" ? "admin" : slugs[g] || g.toLowerCase());

// Test files in the repository and the AC codes their titles name.
const testFiles = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "spec-kit", "spikes", "dist", ".wrangler"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(test|spec)\.tsx?$/.test(e.name) || (/^evals[\\/]/.test(path.relative(repo, p)) && /\.ts$/.test(e.name)))
      testFiles.push(p);
  }
};
for (const d of ["apps", "packages", "e2e", "evals"]) if (fs.existsSync(path.join(repo, d))) walk(path.join(repo, d));
const acTests = {}; // AC code → { file, skipped }
for (const file of testFiles) {
  const rel = path.relative(repo, file).replace(/\\/g, "/");
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    for (const [code] of line.matchAll(/AC-[A-Z]+-\d+\.\d+/g)) {
      const skipped = /\.(skip|todo|fixme)\s*\(/.test(line);
      const prev = acTests[code];
      acTests[code] = { file: prev?.file ?? rel, skipped: prev ? prev.skipped && skipped : skipped };
    }
  }
}
const acStatus = (ac) => (acTests[ac] ? (acTests[ac].skipped ? "Written" : "Passing") : "Not written");
const fileStatus = (rel) => {
  const p = path.join(repo, rel);
  if (!fs.existsSync(p)) return "Not written";
  return /\.(skip|todo|fixme)\s*\(/.test(fs.readFileSync(p, "utf8")) ? "Written" : "Passing";
};
const oldNfr = {};
if (fs.existsSync(path.join(docs, "AC.md")))
  for (const m of read("AC.md").matchAll(/^\| (NFR-[A-Z0-9]+-\d+) \|.*\| ([^|]+) \|$/gm)) oldNfr[m[1]] = m[2].trim();

const ucSpec = {};
for (const m of read("UseCase.md").matchAll(/^\| (UC-\d+) \| ([^|]+) \|[^|]*\| `([^`]+)` \|$/gm)) {
  ucSpec[m[1]] = { title: m[2].trim(), spec: m[3] };
}

const rows = [];
const frs = [];
const problems = [];
for (const [file] of modules) {
  const text = read(path.join("Modules", file));
  for (const part of text.split(/^#{2,3} (?=FR-)/m).slice(1)) {
    const head = part.split("\n")[0];
    const fr = head.match(/^(FR-[A-Z]+-\d+)/)[1];
    const links = (part.match(/^\*\*Links:\*\*(.*)$/m) || [, ""])[1];
    const ucs = [...links.matchAll(/UC-\d+/g)].map((m) => m[0]);
    const acs = [...part.matchAll(/^- \*\*(AC-[A-Z]+-\d+\.\d+)\*\* · ([a-z0-9]+) — (.*)$/gm)];
    frs.push({ fr, file, count: acs.length, ucs });
    if (acs.length === 0) problems.push(`${fr} has no acceptance criterion`);
    for (const [, ac, type] of acs) {
      const [, group, num] = ac.match(/^AC-([A-Z]+)-(\d+)\./);
      if (`FR-${group}-${num}` !== fr) problems.push(`${ac} sits under ${fr}`);
      const s = slug(group, num);
      const test = {
        unit: `packages/domain/src/${s}/${s}.test.ts`,
        property: `packages/domain/src/${s}/${s}.property.test.ts`,
        integration: `apps/api/src/modules/${s}/${s}.int.test.ts`,
        db: `apps/api/src/modules/${s}/${s}.db.test.ts`,
        e2e: ucs[0] && ucSpec[ucs[0]] ? ucSpec[ucs[0]].spec : `e2e/${s}.spec.ts`,
        a11y: `e2e/a11y-${s}.spec.ts`,
        eval: "evals/src/run.ts (golden set)",
      }[type];
      if (!test) problems.push(`${ac}: unknown test type "${type}"`);
      rows.push({ ac, fr, type, uc: ucs.join(", ") || "—", test: test || "?", file });
    }
  }
}
const seen = new Set();
for (const r of rows) { if (seen.has(r.ac)) problems.push(`duplicate ${r.ac}`); seen.add(r.ac); }
for (const f of frs) for (const u of f.ucs) if (!ucSpec[u]) problems.push(`${f.fr} links unknown ${u}`);

const nfrs = [...read("SRS.md").matchAll(/^\| (NFR-[A-Z0-9]+-\d+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)]
  .map((m) => ({ code: m[1], req: m[2].trim(), target: m[3].trim(), how: m[4].trim() }));
const byType = {};
for (const r of rows) byType[r.type] = (byType[r.type] || 0) + 1;

let out = "# Acceptance criteria — traceability\n\n";
out += "**Status:** GENERATED by `scripts/docs/gen-ac.mjs` (`pnpm docs:ac`); do not edit by hand. The gatekeeper checks it with `pnpm docs:check`.\n";
out += "Criteria are written **once**, in `Modules/*.md`; this file lists them with their test file and status. Every pull request that adds or changes tests regenerates it.\n\n";
out += "**Status values** (Process.md S-05): `Not written` (no test names the AC) · `Written` (the test is skipped) · `Passing` (a test names the AC and is not skipped; `main` only takes green merges). The test file shows where the test is, or where it is planned (`Ownership.md` §3). NFR statuses are set by hand in §4 and kept on regeneration.\n\n";
out += "---\n\n## 1. Summary\n\n| Module file | FRs | Acceptance criteria |\n|---|---|---|\n";
for (const [file] of modules) {
  const f = frs.filter((x) => x.file === file);
  out += `| \`Modules/${file}\` | ${f.length} | ${f.reduce((n, x) => n + x.count, 0)} |\n`;
}
out += `| **Total** | **${frs.length}** | **${rows.length}** |\n\n| Test type | Count |\n|---|---|\n`;
for (const t of ["unit", "property", "integration", "db", "e2e", "a11y", "eval"]) if (byType[t]) out += `| ${t} | ${byType[t]} |\n`;
out += "\nEvery FR has at least one acceptance criterion; every criterion has a test type and a planned test file.\n\n## 2. Acceptance criteria\n\n";
for (const [file, label] of modules) {
  out += `### ${label} — \`Modules/${file}\`\n\n| AC | FR | Type | Use case | Planned test file | Status |\n|---|---|---|---|---|---|\n`;
  for (const r of rows.filter((x) => x.file === file)) out += `| ${r.ac} | ${r.fr} | ${r.type} | ${r.uc} | \`${acTests[r.ac]?.file ?? r.test}\` | ${acStatus(r.ac)} |\n`;
  out += "\n";
}
out += "## 3. Use cases and E2E specs\n\n| UC | Title | E2E spec | FRs linking to it | Status |\n|---|---|---|---|---|\n";
for (const [uc, v] of Object.entries(ucSpec)) {
  const linked = frs.filter((f) => f.ucs.includes(uc)).map((f) => f.fr);
  out += `| ${uc} | ${v.title} | \`${v.spec}\` | ${linked.join(", ") || "—"} | ${fileStatus(v.spec)} |\n`;
}
out += "\n## 4. Non-functional requirements\n\nTargets and methods are defined in `SRS.md` §4; this table tracks their status.\n\n";
out += "| NFR | Requirement | Target | How measured | Status |\n|---|---|---|---|---|\n";
for (const n of nfrs) out += `| ${n.code} | ${n.req} | ${n.target} | ${n.how} | ${oldNfr[n.code] ?? "Not measured"} |\n`;

const target = path.join(docs, "AC.md");
if (check) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n") : "";
  if (current !== out) problems.push("AC.md is out of date: run pnpm docs:ac");
  else console.log(`AC.md up to date: FRs ${frs.length}, ACs ${rows.length}, passing ${rows.filter((r) => acStatus(r.ac) === "Passing").length}`);
} else {
  fs.writeFileSync(target, out);
  console.log(`AC.md written: FRs ${frs.length}, ACs ${rows.length}, NFRs ${nfrs.length}, UCs ${Object.keys(ucSpec).length}`);
}
const unlinked = Object.keys(ucSpec).filter((u) => !frs.some((f) => f.ucs.includes(u)));
if (unlinked.length) problems.push(`UCs with no FR link: ${unlinked.join(", ")}`);
if (problems.length) { console.log("PROBLEMS:\n" + problems.join("\n")); process.exitCode = 1; }
else console.log("No problems");
