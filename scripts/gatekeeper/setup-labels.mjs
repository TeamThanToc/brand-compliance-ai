#!/usr/bin/env node
// Owner: Leader (Ownership.md). Creates or updates the pull request labels of Process.md §4.
// Run once by the leader after creating the repository, signed in with `gh auth login`:
//   node scripts/gatekeeper/setup-labels.mjs
import { spawnSync } from "node:child_process";

const LABELS = [
  ["ready", "0e8a16", "Hand to the gatekeeper (Process.md §3 step 9)"],
  ["returned", "d93f0b", "Returned by the gatekeeper; see its comment"],
  ["need-PO", "fbca04", "Needs a decision from the PO/PM"],
  ["contract", "5319e7", "Contract lane (Process.md §6)"],
  ["migration", "1d76db", "Migration lane (Process.md §7); one open at a time"],
  ["docs", "c5def5", "Changes Project_Docs/; needs the leader's approval"],
];

let failed = 0;
for (const [name, color, description] of LABELS) {
  const r = spawnSync("gh", ["label", "create", name, "--color", color, "--description", description, "--force"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (r.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
