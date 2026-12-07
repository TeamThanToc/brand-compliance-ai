// S2: queue consumer streams a sample asset from R2 to the Gemini Files API, runs three calls, deletes the file;
// watchdog delayed message fires; retry delay works.
// Usage: node --env-file=.env scripts/s2-score.mjs --base https://<worker>.workers.dev [--count 10] [--gap 20]
//        [--file "../File checks/artwork checks/Campaign artwork.pdf"]
// Uses only the fictional Nera Finance samples (ADR-022).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BASE, PROJECT_DIR, arg, save, sha256hex, sleep, spikeHeaders, stats, verdictFor } from "./lib.mjs";

const count = Number(arg("count", "10"));
const gapS = Number(arg("gap", "20"));
const file = arg("file", join(PROJECT_DIR, "File checks", "artwork checks", "Campaign artwork.pdf"));
const bytes = readFileSync(file);
const run = Date.now().toString(36);
const ids = [];

for (let i = 1; i <= count; i++) {
  const id = `${run}-${i}`;
  const up = await fetch(`${BASE}/api/s1/upload/${id}?sha256=${sha256hex(bytes)}`, {
    method: "PUT",
    headers: spikeHeaders({ "content-type": "application/pdf" }),
    body: bytes,
  });
  if (!up.ok) throw new Error(`upload ${id} failed: ${up.status} ${await up.text()}`);
  const sub = await (await fetch(`${BASE}/api/s2/submit/${id}`, { method: "POST", headers: spikeHeaders() })).json();
  ids.push(id);
  console.log(`submitted ${id} (watchdog in ${sub.watchdogInSeconds} s)`);
  if (i < count) await sleep(gapS * 1000);
}

const retryId = `${run}-retry`;
await fetch(`${BASE}/api/s2/retrytest/${retryId}`, { method: "POST", headers: spikeHeaders() });

// Poll until every version has a score and a watchdog record, or 20 minutes pass.
const deadline = Date.now() + 20 * 60 * 1000;
const results = {};
while (Date.now() < deadline) {
  for (const id of [...ids, retryId]) results[id] = await (await fetch(`${BASE}/api/s2/result/${id}`, { headers: spikeHeaders() })).json();
  const done = ids.every((id) => results[id].watchdog && (results[id].score || results[id].error)) && results[retryId].retry?.secondAttemptAt;
  if (done) break;
  process.stdout.write(".");
  await sleep(15000);
}
console.log();

const rows = ids.map((id) => {
  const r = results[id];
  const s = r.score;
  return {
    id,
    scored: !!s && s.calls.every((c) => c.status === 200),
    uploadMs: s?.uploadMs,
    callMs: s?.calls.map((c) => c.ms),
    callStatus: s?.calls.map((c) => c.status),
    totalMs: s?.totalMs,
    deleteStatus: s?.deleteStatus,
    attempts: s?.attempts,
    error: r.error?.error,
    watchdogAfterS: r.watchdog?.firedAfterSeconds,
  };
});
for (const r of rows) console.log(JSON.stringify(r));

const scored = rows.filter((r) => r.scored).length;
const watchdogOk = rows.every((r) => typeof r.watchdogAfterS === "number");
const retry = results[retryId].retry;
const verdict = verdictFor(scored === count && watchdogOk && !!retry?.secondAttemptAt);
console.log(`\nS2 ${verdict}: ${scored}/${count} versions scored; watchdog fired for all: ${watchdogOk}; retry gap: ${retry?.retryGapSeconds ?? "none"} s`);
if (scored) console.log(`total per version: ${JSON.stringify(stats(rows.filter((r) => r.scored).map((r) => r.totalMs)))}`);
console.log("Also check the Worker log for 'Exceeded CPU' errors in the queue consumer.");
save(`s2-${new Date().toISOString().slice(0, 10)}`, { file, count, rows, retry, sample: results[ids[0]]?.score, verdict });
