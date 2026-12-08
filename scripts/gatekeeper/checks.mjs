// Owner: Leader (Ownership.md). The gatekeeper's checks, in order (Process.md §8.3).
// The same list runs on a member's machine (`pnpm gatekeeper:checks`) and on the gatekeeper.
//
// Commands are argument lists and never go through a shell: file names, branch names and titles come
// from pull requests, so a shell would let a crafted name run code on the gatekeeper.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Environment for check commands: never the gatekeeper's GitHub token (Process.md §8.2 step 3). */
export function checkEnv() {
  const env = { ...process.env, CI: "true" };
  for (const k of ["GH_TOKEN", "GITHUB_TOKEN", "GATEKEEPER_TOKEN"]) delete env[k];
  return env;
}

/**
 * pnpm without a shell. Under `pnpm <script>`, npm_execpath is pnpm itself (a .exe on Windows, a script
 * elsewhere); otherwise (the gatekeeper workflow calls node directly on Linux) `pnpm` is on PATH.
 */
function resolve(argv) {
  const [cmd, ...args] = argv;
  if (cmd !== "pnpm") return [cmd, args];
  const pm = process.env.npm_execpath;
  if (pm && /pnpm/i.test(path.basename(pm))) {
    return /\.[cm]?js$/i.test(pm) ? [process.execPath, [pm, ...args]] : [pm, args];
  }
  return ["pnpm", args];
}

/** Shown in logs; arguments with spaces are quoted for reading only, nothing parses this string. */
export function show(argv) {
  return argv.map((a) => (/[\s"]/.test(a) ? JSON.stringify(a) : a)).join(" ");
}

/** argv = [command, ...arguments]. Runs without a shell. */
export function run(argv, { cwd = process.cwd(), env = checkEnv(), quiet = false } = {}) {
  const started = Date.now();
  const [cmd, args] = resolve(argv);
  // The command is always the first element of a fixed array in this file or run.mjs (git, gh, pnpm, the
  // scanners), never PR data; PR data reaches only `args`, and no shell is involved, so nothing is interpreted.
  // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process
  const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `${r.error.message}\n` : ""}`;
  if (!quiet) process.stdout.write(output);
  return { ok: r.status === 0, status: r.status, output, seconds: Math.round((Date.now() - started) / 1000) };
}

const TOOLS = {
  gitleaks: ["gitleaks", "version"],
  semgrep: ["semgrep", "--version"],
  "osv-scanner": ["osv-scanner", "--version"],
  oasdiff: ["oasdiff", "--version"],
  squawk: ["squawk", "--version"],
};

export function hasTool(name) {
  return run(TOOLS[name] ?? [name, "--version"], { quiet: true }).ok;
}

/** Migration files the change adds or edits (all of them when there is no base to compare with). */
function migrationFiles(root, base) {
  const dir = path.join(root, "packages/db/migrations");
  if (!fs.existsSync(dir)) return [];
  let names = fs.readdirSync(dir).filter((f) => f.endsWith(".sql"));
  if (base) {
    const diff = run(["git", "diff", "--name-only", "--diff-filter=AM", `${base}...HEAD`, "--", "packages/db/migrations"], {
      cwd: root,
      quiet: true,
    });
    if (diff.ok) {
      const changed = new Set(diff.output.split(/\r?\n/).map((l) => l.trim().split("/").pop()));
      names = names.filter((f) => changed.has(f));
    }
  }
  return names.map((f) => path.posix.join("packages/db/migrations", f));
}

/**
 * @param {{ root: string, base: string | null }} o  base = git ref to compare with (origin/main); null when there is none
 * @returns {{ name: string, tool?: string, cmd: string[] | (() => string[] | null) }[]}
 */
export function checks({ root, base }) {
  return [
    { name: "Install from the lockfile", cmd: ["pnpm", "install", "--frozen-lockfile"] },
    { name: "Generated files up to date", cmd: ["pnpm", "gen:check"] },
    { name: "Documents: AC table and references", cmd: ["pnpm", "docs:check"] },
    { name: "Lint", cmd: ["pnpm", "lint"] },
    { name: "Types", cmd: ["pnpm", "typecheck"] },
    { name: "Tests", cmd: ["pnpm", "test"] },
    { name: "Fixtures against the contracts", cmd: ["pnpm", "fixtures:validate"] },
    {
      name: "Contract: no breaking change",
      tool: "oasdiff",
      cmd: () => {
        if (!base) return null;
        const baseFile = path.join(os.tmpdir(), `openapi-base-${process.pid}.json`);
        const show = run(["git", "show", `${base}:packages/contracts/openapi.json`], { cwd: root, quiet: true });
        if (!show.ok) return null; // no contract on the base yet
        fs.writeFileSync(baseFile, show.output);
        return ["oasdiff", "breaking", baseFile, "packages/contracts/openapi.json", "--fail-on", "ERR"];
      },
    },
    {
      name: "Migrations lint",
      tool: "squawk",
      cmd: () => {
        const files = migrationFiles(root, base);
        return files.length ? ["squawk", ...files] : null;
      },
    },
    { name: "Migrations apply on the ci branch", cmd: ["pnpm", "--filter", "@bcai/db", "run", "--if-present", "migrate"] },
    { name: "E2E and accessibility", cmd: ["pnpm", "-r", "--if-present", "test:e2e"] },
    {
      name: "Secrets",
      tool: "gitleaks",
      cmd: base
        ? ["gitleaks", "git", "--no-banner", "--redact", `--log-opts=${base}..HEAD`]
        : ["gitleaks", "dir", "--no-banner", "--redact", "."],
    },
    { name: "Code patterns", tool: "semgrep", cmd: ["semgrep", "scan", "--config", "p/default", "--metrics=off", "--error", "--quiet"] },
    { name: "Dependencies", tool: "osv-scanner", cmd: ["osv-scanner", "--lockfile=pnpm-lock.yaml"] },
  ];
}

/**
 * Runs every check; stops at the first failure.
 * strictTools: a missing tool fails the run (gatekeeper); otherwise it is reported and skipped (member machine).
 */
export function runChecks({ root, base, strictTools }) {
  const results = [];
  for (const c of checks({ root, base })) {
    if (c.tool && !hasTool(c.tool)) {
      const msg = `${c.tool} is not installed (Process.md §8.1)`;
      results.push({ name: c.name, ok: !strictTools, skipped: !strictTools, output: msg, seconds: 0 });
      console.log(`\n${strictTools ? "✗" : "–"} ${c.name}: ${msg}`);
      if (strictTools) return { ok: false, results };
      continue;
    }
    const cmd = typeof c.cmd === "function" ? c.cmd() : c.cmd;
    if (cmd === null) {
      results.push({ name: c.name, ok: true, skipped: true, output: "nothing to check", seconds: 0 });
      console.log(`\n– ${c.name}: nothing to check`);
      continue;
    }
    console.log(`\n▶ ${c.name}: ${show(cmd)}`);
    const r = run(cmd, { cwd: root });
    results.push({ name: c.name, ok: r.ok, output: r.output, seconds: r.seconds });
    console.log(`${r.ok ? "✓" : "✗"} ${c.name} (${r.seconds}s)`);
    if (!r.ok) return { ok: false, results };
  }
  return { ok: true, results };
}
