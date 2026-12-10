// Owner: Leader (Ownership.md). Builds the web app and deploys the Worker to one environment.
//   DEPLOY_ENV=dev|production|demo pnpm --filter @bcai/api run deploy
// dev and production are run by .github/workflows/deploy.yml after the migrations ran.
// demo is run by hand: the web app in mock mode as static files (wrangler.demo.jsonc), no API or database.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const target = process.env.DEPLOY_ENV;
if (target !== "dev" && target !== "production" && target !== "demo") {
  console.error("Set DEPLOY_ENV to dev, production or demo");
  process.exit(2);
}
const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(apiDir, "../..");
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...opts });

if (target === "demo") {
  // Every module on, with the in-browser fictional data; nothing reaches a server.
  run("pnpm", ["--filter", "@bcai/web", "build"], { cwd: root, env: { ...process.env, VITE_DATA_MODE: "mock" } });
  run("pnpm", ["exec", "wrangler", "deploy", "--config", "wrangler.demo.jsonc"], { cwd: apiDir });
  process.exit(0);
}

// The deployed web app talks to the real API; modules stay behind their flags, off by default.
run("pnpm", ["--filter", "@bcai/web", "build"], { cwd: root, env: { ...process.env, VITE_DATA_MODE: "http" } });
run("node", ["--experimental-strip-types", "scripts/provision.ts", target], { cwd: root });
const version = (process.env.GITHUB_SHA ?? "local").slice(0, 7);
run("pnpm", ["exec", "wrangler", "deploy", "--env", target, "--var", `APP_VERSION:${version}`], { cwd: apiDir });
