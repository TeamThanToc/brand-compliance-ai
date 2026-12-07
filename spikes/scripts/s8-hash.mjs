// S8: does password hashing fit the Workers Free CPU limit?
// Usage: node --env-file=.env scripts/s8-hash.mjs --base https://<worker>.workers.dev [--count 20]
// Locally, wall time approximates CPU time (the work is CPU-bound); the deployed run is the real test.
import { BASE, arg, save, spikeHeaders, stats, timed, verdictFor } from "./lib.mjs";

const count = Number(arg("count", "20"));

async function series(name, url) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const { value: res, ms } = await timed(() => fetch(url, { method: "POST", headers: spikeHeaders() }));
    const text = await res.text();
    rows.push({ status: res.status, ms, cpuLimit: /exceeded|cpu/i.test(text) && !res.ok });
  }
  const ok = rows.filter((r) => r.status === 200).length;
  console.log(`${name}: ${ok}/${count} OK, CPU-limit errors ${rows.filter((r) => r.cpuLimit).length}, time ${JSON.stringify(stats(rows.map((r) => r.ms)))}`);
  return { name, ok, count, rows };
}

// Baseline: a request that does no CPU work.
const base = [];
for (let i = 0; i < count; i++) base.push((await timed(() => fetch(`${BASE}/api/health`))).ms);
console.log(`baseline /api/health: ${JSON.stringify(stats(base))}`);

const out = [await series("better-auth default (scrypt) hash+verify", `${BASE}/api/s8/better-auth`)];
for (const iter of [10000, 50000, 100000]) out.push(await series(`PBKDF2-SHA256 ${iter} iterations (one derive)`, `${BASE}/api/s8/pbkdf2?iter=${iter}`));
const over = await (await fetch(`${BASE}/api/s8/pbkdf2?iter=600000`, { method: "POST", headers: spikeHeaders() })).json();
console.log(`PBKDF2 600000 iterations (OWASP 2023 level): ${over.ok ? "accepted" : `refused: ${over.error}`}`);

const ba = out[0];
const verdict = verdictFor(ba.ok === count);
console.log(`\nS8 ${verdict}: Better Auth default hashing ${ba.ok}/${count} sign-up+sign-in equivalents succeeded`);
save(`s8-${new Date().toISOString().slice(0, 10)}`, { baseline: stats(base), series: out, pbkdf2_600k: over, verdict });
