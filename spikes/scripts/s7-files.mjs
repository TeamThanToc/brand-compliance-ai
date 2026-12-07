// S7: Gemini Files API retention, metadata and delete.
// Usage: node --env-file=.env scripts/s7-files.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT_DIR, save } from "./lib.mjs";
import { GEMINI, key } from "./gemini.mjs";

const bytes = readFileSync(join(PROJECT_DIR, "File checks", "artwork checks", "Campaign artwork.pdf"));
const auth = { "x-goog-api-key": key() };

const start = await fetch(`${GEMINI}/upload/v1beta/files`, {
  method: "POST",
  headers: { ...auth, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(bytes.length), "X-Goog-Upload-Header-Content-Type": "application/pdf", "Content-Type": "application/json" },
  body: JSON.stringify({ file: { display_name: "s7-spike" } }),
});
const url = start.headers.get("x-goog-upload-url");
if (!url) throw new Error(`start failed: ${start.status} ${await start.text()}`);
const up = await fetch(url, { method: "POST", headers: { "Content-Length": String(bytes.length), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" }, body: bytes });
const { file } = await up.json();
console.log("uploaded:", { name: file.name, state: file.state, sizeBytes: file.sizeBytes, createTime: file.createTime, expirationTime: file.expirationTime, sha256Hash: file.sha256Hash });

const retentionHours = (Date.parse(file.expirationTime) - Date.parse(file.createTime)) / 3.6e6;
const list = await (await fetch(`${GEMINI}/v1beta/files?pageSize=100`, { headers: auth })).json();
const del = await fetch(`${GEMINI}/v1beta/${file.name}`, { method: "DELETE", headers: auth });
const after = await fetch(`${GEMINI}/v1beta/${file.name}`, { headers: auth });
console.log(`retention: ${retentionHours.toFixed(1)} h; files listed before delete: ${(list.files ?? []).length}; DELETE -> ${del.status}; GET after delete -> ${after.status}`);

const verdict = del.ok && !after.ok ? "PASS" : "FAIL";
console.log(`\nS7 ${verdict}: delete works = ${del.ok && !after.ok}; provider keeps files ${retentionHours.toFixed(1)} h if not deleted`);
save(`s7-${new Date().toISOString().slice(0, 10)}`, { retentionHours, fileMeta: { state: file.state, sizeBytes: file.sizeBytes, hasSha256: !!file.sha256Hash }, deleteStatus: del.status, getAfterDeleteStatus: after.status, verdict });
