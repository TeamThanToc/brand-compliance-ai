// S1: 10 x 20 MB uploads through the Worker to R2 with the SHA-256 checked by R2; a wrong hash must be rejected;
// static assets must not invoke the Worker (check the Worker log while this runs).
// Usage: node --env-file=.env scripts/s1-upload.mjs --base https://<worker>.workers.dev [--count 10] [--mb 20]
import { randomBytes } from "node:crypto";
import { BASE, arg, save, sha256hex, spikeHeaders, stats, timed, verdictFor } from "./lib.mjs";

const count = Number(arg("count", "10"));
const mb = Number(arg("mb", "20"));
const body = randomBytes(mb * 1024 * 1024);
const hash = sha256hex(body);
const rows = [];

for (let i = 1; i <= count; i++) {
  const { value: res, ms } = await timed(() =>
    fetch(`${BASE}/api/s1/upload/big-${i}?sha256=${hash}`, {
      method: "PUT",
      headers: spikeHeaders({ "content-type": "application/octet-stream" }),
      body,
    }),
  );
  const json = await res.json().catch(async () => ({ raw: (await res.text()).slice(0, 200) }));
  const okHash = json?.checksums?.sha256 === hash;
  rows.push({ i, status: res.status, ms, ok: res.ok && okHash, error: json.error });
  console.log(`upload ${i}/${count}: HTTP ${res.status} in ${ms} ms, stored sha256 matches: ${okHash}${json.error ? `, error: ${json.error}` : ""}`);
}

// Wrong hash: R2 must reject.
const wrong = sha256hex(Buffer.from("not the same bytes"));
const bad = await fetch(`${BASE}/api/s1/upload/wrong-hash?sha256=${wrong}`, {
  method: "PUT",
  headers: spikeHeaders({ "content-type": "application/octet-stream" }),
  body: body.subarray(0, 1024 * 1024),
});
const badJson = await bad.json().catch(() => ({}));
const wrongRejected = !bad.ok;
console.log(`wrong hash: HTTP ${bad.status} -> ${wrongRejected ? "REJECTED (good)" : "ACCEPTED (bad)"} ${badJson.error ?? ""}`);

// Release-gate read: checksum available from HEAD without downloading.
const head = await (await fetch(`${BASE}/api/s1/head/big-1`, { headers: spikeHeaders() })).json();
console.log(`head big-1: sha256 ${head?.checksums?.sha256 === hash ? "available and matches" : "MISSING or different"}`);

// Static assets: 20 requests; the Worker log should show none of them.
let assetOk = 0;
for (let i = 0; i < 20; i++) if ((await fetch(`${BASE}/`)).ok) assetOk++;
console.log(`static asset requests OK: ${assetOk}/20 (now check the Worker log/tail: it should show 0 of these)`);

const passed = rows.filter((r) => r.ok).length;
const verdict = verdictFor(passed === count && wrongRejected);
console.log(`\nS1 ${verdict}: ${passed}/${count} uploads of ${mb} MB ok; wrong hash rejected: ${wrongRejected}; time ${JSON.stringify(stats(rows.map((r) => r.ms)))}`);
save(`s1-${new Date().toISOString().slice(0, 10)}`, { mb, count, rows, wrongHash: { status: bad.status, rejected: wrongRejected, error: badJson.error }, headHasSha256: head?.checksums?.sha256 === hash, assetOk, verdict });
