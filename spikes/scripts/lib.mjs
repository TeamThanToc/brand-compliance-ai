// Shared helpers for the spike drivers.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SPIKES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
export const PROJECT_DIR = join(SPIKES_DIR, "..");

export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

export const BASE = arg("base", "http://localhost:8787").replace(/\/$/, "");
export const TARGET = BASE.includes("localhost") || BASE.includes("127.0.0.1") ? "local" : "deployed";

export function spikeHeaders(extra = {}) {
  const token = process.env.SPIKE_TOKEN;
  if (!token) throw new Error("SPIKE_TOKEN is not set (run with: node --env-file=.env scripts/...)");
  return { "x-spike-token": token, ...extra };
}

export const sha256hex = (buf) => createHash("sha256").update(buf).digest("hex");

export async function timed(fn) {
  const t = performance.now();
  const value = await fn();
  return { value, ms: Math.round(performance.now() - t) };
}

export function stats(values) {
  const s = [...values].sort((a, b) => a - b);
  const pick = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, min: s[0], p50: pick(0.5), p95: pick(0.95), max: s[s.length - 1] };
}

export function save(name, data) {
  const dir = join(SPIKES_DIR, "results");
  mkdirSync(dir, { recursive: true });
  // Worker spikes are prefixed local- or deployed-; Gemini-only spikes (no --base) are not.
  const file = join(dir, process.argv.includes("--base") ? `${TARGET}-${name}.json` : `${name}.json`);
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), target: TARGET, base: BASE, ...data }, null, 2));
  console.log(`\nSaved ${file}`);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Local wrangler dev does not enforce the Free CPU limit, so a local run can only show that the code works. */
export const verdictFor = (passed) => (TARGET === "local" ? `LOCAL-${passed ? "WORKS" : "BROKEN"} (CPU limit not enforced locally)` : passed ? "PASS" : "FAIL");
