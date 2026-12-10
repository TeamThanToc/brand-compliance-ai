// Owner: Leader (Ownership.md). Creates what Wrangler cannot declare: the queue (and an R2 bucket, if one is bound) of
// one environment (DevOps-SRE.md §2). Idempotent: an existing bucket or queue is left as it is.
//
//   node --experimental-strip-types scripts/provision.ts dev|production
//
// Needs CLOUDFLARE_API_TOKEN (Workers Scripts, Workers KV Storage and Queues edit) and CLOUDFLARE_ACCOUNT_ID in the environment.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "apps/api");
const target = process.argv[2];
if (target !== "dev" && target !== "production") {
  console.error("Usage: provision.ts dev|production");
  process.exit(2);
}

// wrangler.jsonc: drop whole-line comments, then parse.
const text = fs.readFileSync(path.join(apiDir, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "");
const config = JSON.parse(text) as {
  env: Record<string, { r2_buckets?: { bucket_name: string }[]; queues: { producers: { queue: string }[] } }>;
};
const env = config.env[target];
if (!env) throw new Error(`No env.${target} in wrangler.jsonc`);

function wrangler(args: string[]): void {
  try {
    execFileSync("pnpm", ["exec", "wrangler", ...args], { cwd: apiDir, stdio: "pipe", encoding: "utf8", shell: process.platform === "win32" });
    console.log(`created: ${args.slice(0, 3).join(" ")}`);
  } catch (err) {
    const out = String((err as { stdout?: string }).stdout ?? "") + String((err as { stderr?: string }).stderr ?? "");
    if (/already exists|already taken|already own/i.test(out)) {
      console.log(`exists:  ${args.slice(0, 3).join(" ")}`);
      return;
    }
    console.error(out);
    throw new Error(`wrangler ${args.join(" ")} failed`);
  }
}

// KV namespaces (ADR-064) are created by `wrangler deploy` itself.
for (const b of env.r2_buckets ?? []) wrangler(["r2", "bucket", "create", b.bucket_name]);
for (const q of env.queues.producers) wrangler(["queues", "create", q.queue]);
