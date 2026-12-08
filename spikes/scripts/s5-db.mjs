// S5: Neon from the Worker. Run once after the database has been idle > 5 minutes (cold), then again (warm).
// Usage: node --env-file=.env scripts/s5-db.mjs --base https://<worker>.workers.dev --label cold|warm
import { BASE, arg, save, spikeHeaders, timed } from "./lib.mjs";

const label = arg("label", "run");
const { value: res, ms } = await timed(() => fetch(`${BASE}/api/s5/db`, { headers: spikeHeaders() }));
const json = await res.json();
console.log("S5 %s: HTTP %d, round trip %d ms", label, res.status, ms, json);
const verdict = json.ok && (label !== "cold" || ms <= 3000) ? "PASS" : "FAIL";
console.log(`S5 ${label} ${verdict} (cold start must be <= 3000 ms; interactive transaction must work)`);
save(`s5-${label}-${new Date().toISOString().slice(0, 10)}`, { label, roundTripMs: ms, ...json, verdict });
