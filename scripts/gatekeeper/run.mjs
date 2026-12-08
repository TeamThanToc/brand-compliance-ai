#!/usr/bin/env node
// Owner: Leader (Ownership.md). The gatekeeper loop (ADR-055, Process.md §8).
//
//   node scripts/gatekeeper/run.mjs --local   run the checks on this working tree (members, before `ready`)
//   node scripts/gatekeeper/run.mjs           process every open PR labelled `ready`, oldest first
//
// Queue mode needs: GH_TOKEN (gatekeeper account), LEADER_LOGINS (comma-separated GitHub logins whose
// approval unlocks protected files), optional GATEKEEPER_LOG_ISSUE (issue number for the merge log),
// optional GATEKEEPER_AGENT_CMD (command that tries to resolve a trivial rebase conflict).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkEnv, run, runChecks, show } from "./checks.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const local = process.argv.includes("--local");

// Files that need the leader's approval (AGENTS.md rule 4, Process.md §10).
const PROTECTED = [/^Project_Docs\//, /^AGENTS\.md$/, /^CLAUDE\.md$/, /^GEMINI\.md$/, /^\.github\//, /^scripts\/gatekeeper\//, /^scripts\/gen\//, /^package\.json$/, /^pnpm-workspace\.yaml$/, /^tsconfig\.base\.json$/];
// Generated files any slot may change through their generator (Ownership.md §4).
const GENERATED = [
  /^packages\/contracts\/src\/index\.ts$/,
  /^packages\/contracts\/openapi\.json$/,
  /^packages\/db\/src\/schema\/index\.ts$/,
  /^packages\/db\/migrations\/meta\//,
  /^apps\/api\/src\/modules\.gen\.ts$/,
  /^apps\/web\/src\/screens\.gen\.ts$/,
  /^Project_Docs\/AC\.md$/,
  /^pnpm-lock\.yaml$/,
];
const MIGRATIONS = /^packages\/db\/migrations\//;

// Every command is an argument list (no shell): branch names, titles and file names come from pull requests.
const sh = (argv, opts = {}) => run(argv, { cwd: root, env: process.env, quiet: true, ...opts });
const must = (argv) => {
  const r = sh(argv);
  if (!r.ok) throw new Error(`${show(argv)}\n${r.output}`);
  return r.output.trim();
};
const gh = (...args) => JSON.parse(must(["gh", ...args]) || "null");
// Git talks to GitHub with the gatekeeper token through the GitHub CLI; nothing is stored in .git/config,
// and check commands (which run without GH_TOKEN) get no credentials.
const GIT_AUTH = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];

function hasRef(ref) {
  return sh(["git", "rev-parse", "--verify", "--quiet", ref]).ok;
}

// ---------------------------------------------------------------- local mode
if (local) {
  const base = hasRef("origin/main") ? "origin/main" : null;
  if (!base) console.log("No origin/main here: the contract diff is skipped and secrets are scanned in the working tree.");
  const { ok, results } = runChecks({ root, base, strictTools: false });
  const skipped = results.filter((r) => r.skipped).map((r) => r.name);
  console.log(`\n${ok ? "All checks passed" : "A check failed"}${skipped.length ? `; skipped here: ${skipped.join(", ")}` : ""}.`);
  process.exit(ok ? 0 : 1);
}

// ---------------------------------------------------------------- queue mode
for (const k of ["GH_TOKEN"]) if (!process.env[k]) throw new Error(`${k} is not set`);
const leaders = (process.env.LEADER_LOGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const logIssue = process.env.GATEKEEPER_LOG_ISSUE;

/** Touch zones from Ownership.md §3: slot → list of path regexes. */
function touchZones() {
  const md = fs.readFileSync(path.join(root, "Project_Docs/Ownership.md"), "utf8");
  const section = md.split(/^## 3\. Touch zones/m)[1]?.split(/^## /m)[0] ?? "";
  const zones = {};
  for (const m of section.matchAll(/^\| (M\d|Leader) \| (.+) \|$/gm)) {
    zones[m[1]] = [...m[2].matchAll(/`([^`]+)`/g)].map(([, glob]) =>
      new RegExp(
        "^" +
          glob
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*\*/g, "\u0000")
            .replace(/\*/g, "[^/]*")
            .replace(/\u0000/g, ".*") +
          (glob.endsWith("*") ? "" : "$"),
      ),
    );
  }
  return zones;
}

function slotOf(body) {
  return /^\s*(?:\*\*)?Slot(?:\*\*)?:\s*(M[1-6]|Leader)\b/im.exec(body ?? "")?.[1] ?? null;
}

/** Returns a reason string if the PR breaks a rule, else null. */
function ruleProblem(pr, zones) {
  const slot = slotOf(pr.body);
  if (!slot) return "The pull request body has no `Slot: M1…M6 | Leader` line (template).";
  const files = pr.files.map((f) => f.path);
  const approvedByLeader = pr.reviews.some((r) => r.state === "APPROVED" && leaders.includes(r.author?.login));
  const isMigration = pr.labels.some((l) => l.name === "migration");

  const protectedHits = files.filter((f) => PROTECTED.some((re) => re.test(f)) && !GENERATED.some((re) => re.test(f)));
  if (protectedHits.length && !approvedByLeader)
    return `Protected files need an approving review from the leader: ${protectedHits.join(", ")}`;

  const others = Object.entries(zones).filter(([s]) => s !== slot && s !== "Leader");
  const outside = files.filter((f) => {
    if (GENERATED.some((re) => re.test(f))) return false;
    if (MIGRATIONS.test(f)) return !isMigration;
    if (slot === "Leader") return others.some(([, res]) => res.some((re) => re.test(f))) && !approvedByLeader;
    if (PROTECTED.some((re) => re.test(f))) return false; // already approved above
    return !(zones[slot] ?? []).some((re) => re.test(f));
  });
  if (outside.length) return `Files outside the touch zone of ${slot} (Ownership.md §3): ${outside.join(", ")}`;
  return null;
}

function tail(text, lines = 60) {
  return text.split(/\r?\n/).slice(-lines).join("\n");
}

function comment(n, body) {
  const file = path.join(os.tmpdir(), `gk-comment-${n}.md`);
  fs.writeFileSync(file, body);
  must(["gh", "pr", "comment", String(n), "--body-file", file]);
}

function giveBack(pr, reason, log = "") {
  const since = sh(["git", "log", "--oneline", `${pr.baseOid ?? "origin/main"}..origin/main`]).output.trim();
  comment(
    pr.number,
    [
      `**Returned by the gatekeeper.** ${reason}`,
      log ? `\n<details><summary>Log (last lines)</summary>\n\n\`\`\`\n${tail(log)}\n\`\`\`\n</details>` : "",
      since ? `\nMerged on \`main\` since this branch was cut:\n\`\`\`\n${since}\n\`\`\`` : "",
      "\nFix it, then label `ready` again (Process.md §3).",
    ].join("\n"),
  );
  must(["gh", "pr", "edit", String(pr.number), "--remove-label", "ready", "--add-label", "returned"]);
}

function logLine(text) {
  console.log(text);
  if (logIssue) {
    const file = path.join(os.tmpdir(), "gk-log.md");
    fs.writeFileSync(file, text);
    sh(["gh", "issue", "comment", String(Number(logIssue)), "--body-file", file]);
  }
}

/** Rebase the PR onto origin/main in a local branch. Returns { ok, reason }. */
function rebase(pr) {
  const n = pr.number;
  must(["git", ...GIT_AUTH, "fetch", "--quiet", "origin", "main"]);
  must(["git", ...GIT_AUTH, "fetch", "--quiet", "--force", "origin", `pull/${n}/head:gk/pr-${n}`]);
  must(["git", "checkout", "--quiet", "--force", `gk/pr-${n}`]);
  pr.baseOid = must(["git", "merge-base", `gk/pr-${n}`, "origin/main"]);
  if (sh(["git", "rebase", "origin/main"]).ok) return { ok: true, resolved: false };

  const conflicted = sh(["git", "diff", "--name-only", "--diff-filter=U"]).output.trim();
  const agent = process.env.GATEKEEPER_AGENT_CMD;
  if (agent) {
    // The agent may only resolve trivial conflicts (Process.md §8.4); it is told the files and the rule.
    // It runs without the gatekeeper token, like the checks. The command is the leader's repository
    // variable, never pull request text; the PR number and file names reach it only as environment variables.
    sh(["bash", "-c", agent], { env: { ...checkEnv(), GK_PR: String(n), GK_CONFLICTS: conflicted } });
    const left = sh(["git", "diff", "--name-only", "--diff-filter=U"]).output.trim();
    if (!left && sh(["git", "-c", "core.editor=true", "rebase", "--continue"], { env: { ...process.env, GIT_EDITOR: "true" } }).ok)
      return { ok: true, resolved: true };
  }
  sh(["git", "rebase", "--abort"]);
  return { ok: false, reason: `Rebase onto main has conflicts in: ${conflicted.split("\n").join(", ")}` };
}

function merge(pr, resolved) {
  const n = pr.number;
  if (resolved) {
    // Push the resolved rebase to the PR branch (fork PRs allow maintainer edits by default), then merge that head.
    const remote = `https://github.com/${pr.headRepositoryOwner.login}/${pr.headRepository.name}.git`;
    must(["git", ...GIT_AUTH, "push", `--force-with-lease=${pr.headRefName}:${pr.headRefOid}`, remote, `HEAD:refs/heads/${pr.headRefName}`]);
    pr.headRefOid = must(["git", "rev-parse", "HEAD"]);
  }
  must(["gh", "pr", "merge", String(n), "--squash", "--match-head-commit", pr.headRefOid, "--subject", `${pr.title} (#${n})`]);
}

// ---------------------------------------------------------------- main loop
const zones = touchZones();
const seen = new Set();
for (;;) {
  const prs = gh(
    "pr", "list", "--state", "open", "--label", "ready", "--limit", "50", "--json",
    "number,title,body,createdAt,headRefOid,headRefName,headRepository,headRepositoryOwner,files,labels,reviews",
  )
    .filter((p) => !seen.has(`${p.number}:${p.headRefOid}`))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!prs.length) break;
  const pr = prs[0];
  seen.add(`${pr.number}:${pr.headRefOid}`);
  const started = Date.now();
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  console.log(`\n=== #${pr.number} ${pr.title}`);

  try {
    const problem = ruleProblem(pr, zones);
    if (problem) {
      giveBack(pr, problem);
      logLine(`${stamp} · #${pr.number} · returned (rules) · ${problem}`);
      continue;
    }
    const rb = rebase(pr);
    if (!rb.ok) {
      giveBack(pr, rb.reason);
      logLine(`${stamp} · #${pr.number} · returned (rebase)`);
      continue;
    }
    const { ok, results } = runChecks({ root, base: "origin/main", strictTools: true });
    const minutes = Math.round((Date.now() - started) / 60000);
    if (!ok) {
      const failed = results.at(-1);
      giveBack(pr, `Check failed: **${failed.name}**.`, failed.output);
      logLine(`${stamp} · #${pr.number} · returned (${failed.name}) · ${minutes} min`);
      continue;
    }
    merge(pr, rb.resolved);
    logLine(`${stamp} · #${pr.number} · merged${rb.resolved ? " (trivial conflict resolved)" : ""} · ${minutes} min · ${pr.title}`);
  } catch (err) {
    console.error(err);
    logLine(`${stamp} · #${pr.number} · gatekeeper error, left labelled ready · ${String(err.message).split("\n")[0]}`);
  } finally {
    sh(["git", "checkout", "--quiet", "--force", "main"]);
    sh(["git", "reset", "--quiet", "--hard", "origin/main"]);
    sh(["git", "branch", "-D", `gk/pr-${pr.number}`]);
  }
}
console.log("\nNo pull request left labelled ready.");
