// Owner: M4 (Ownership.md). The HTML summary file of a release export (FR-REL-05), built in the browser
// while the prototype has no export endpoint.
import type { ReleaseRecord } from "@bcai/contracts";
import { BAND_LABEL, CHECK_LABEL, CHECK_NO, CHECK_ORDER } from "../../lib/copy";

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The HTML summary for the print vendor; every value is escaped (Cybersecurity T10). */
export function summaryHtml(r: ReleaseRecord): string {
  const m = r.manifest;
  const rows: [string, string][] = [
    ["Release", m.displayId],
    ["Campaign", m.campaignName],
    ["Asset", `${m.assetDisplayId} v${m.versionNo} — ${m.assetName}`],
    ["File SHA-256", m.fileSha256],
    ["Approval", `${m.approvalDisplayId} by ${m.approvingCheckerName}`],
    ...CHECK_ORDER.map((ct): [string, string] => [`Check ${CHECK_NO[ct]} ${CHECK_LABEL[ct]}`, `${BAND_LABEL[m.finalBands[ct]]} · pack ${m.packsPerCheck[ct]}`]),
    ["Overall", BAND_LABEL[m.finalBands.overall]],
    ["Released by", m.releasedByName],
    ["Released at", `${m.releasedAtSgt} (${m.releasedAtUtc})`],
  ];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(m.displayId)} summary</title>
<style>body{font:14px/1.5 system-ui,sans-serif;margin:32px;color:#111}table{border-collapse:collapse}td{border:1px solid #ccc;padding:6px 10px;vertical-align:top}td:first-child{font-weight:600;background:#f6f6f6}</style>
</head><body><h1>${esc(m.displayId)} — release summary</h1><table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table></body></html>`;
}
