// S6: send one email from the Worker through Brevo to an address that is NOT the Brevo account owner.
// Usage: node --env-file=.env scripts/s6-email.mjs --base https://<worker>.workers.dev --to someone@example.com
import { BASE, arg, save, spikeHeaders } from "./lib.mjs";

const to = arg("to");
if (!to) throw new Error("--to is required (use a teammate's address, not the Brevo account owner)");
const res = await fetch(`${BASE}/api/s6/email?to=${encodeURIComponent(to)}`, { method: "POST", headers: spikeHeaders() });
const json = await res.json();
console.log("S6: HTTP %d", res.status, json);
console.log("PASS only if the recipient finds the mail in the INBOX (not spam). Record where it landed.");
save(`s6-${new Date().toISOString().slice(0, 10)}`, { accepted: json.ok, status: json.status, body: json.body });
