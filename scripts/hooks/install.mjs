// Owner: Leader (Ownership.md). Points Git at scripts/hooks (runs on `pnpm install`, as the root `prepare` script).
// Does nothing outside a Git working tree (for example in a CI cache or a downloaded copy).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const inRepo = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { encoding: "utf8" });
if (inRepo.status === 0 && inRepo.stdout.trim() === "true") {
  spawnSync("git", ["config", "core.hooksPath", "scripts/hooks"], { stdio: "inherit" });
  // Linux and macOS skip a hook that is not executable; Windows Git runs it through its own shell.
  if (process.platform !== "win32") fs.chmodSync(path.join(dir, "pre-commit"), 0o755);
}
