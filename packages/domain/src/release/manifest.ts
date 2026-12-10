// Owner: M4 (Ownership.md). Release manifest (FR-REL-04) and export package (FR-REL-05). Pure: the
// API reads the facts and writes the files; this decides their content and names.
import {
  ReleaseManifestSchema,
  type Band,
  type CheckType,
  type DecisionKind,
  type ReleaseManifest,
} from "@bcai/contracts";
import { sgtStamp } from "./gates.js";

export const CHECK_TYPES = ["logo", "brand", "mas"] as const satisfies readonly CheckType[];

/** What a manifest is built from, read in the release transaction. */
export interface ManifestFacts {
  releaseId: string;
  displayId: string;
  campaign: { id: string; name: string };
  asset: { displayId: string; name: string };
  version: { versionNo: number; sha256: string; mime: string; sizeBytes: number };
  approval: { id: string; displayId: string; checkerName: string };
  /** Pack reference (`CODE@version`) of the latest run of each check; missing for a check that never ran. */
  packsPerCheck: Partial<Record<CheckType, string>>;
  /** Model and prompt of the latest result of each check that has one. */
  modelsAndPrompts: { checkType: CheckType; modelId: string; promptVersion: string }[];
  finalBands: Record<CheckType | "overall", Band>;
  releasedBy: { id: string; name: string };
  releasedAt: string;
}

/**
 * Builds the manifest stored with the release (FR-REL-04).
 * @throws when a field is missing or malformed, so a release never stores an incomplete manifest.
 */
export function buildManifest(f: ManifestFacts): ReleaseManifest {
  return ReleaseManifestSchema.parse({
    releaseId: f.releaseId,
    displayId: f.displayId,
    campaignId: f.campaign.id,
    campaignName: f.campaign.name,
    assetDisplayId: f.asset.displayId,
    assetName: f.asset.name,
    versionNo: f.version.versionNo,
    fileSha256: f.version.sha256,
    mime: f.version.mime,
    sizeBytes: f.version.sizeBytes,
    approvalId: f.approval.id,
    approvalDisplayId: f.approval.displayId,
    approvingCheckerName: f.approval.checkerName,
    packsPerCheck: { logo: f.packsPerCheck.logo ?? "—", brand: f.packsPerCheck.brand ?? "—", mas: f.packsPerCheck.mas ?? "—" },
    modelsAndPrompts: CHECK_TYPES.flatMap((ct) => f.modelsAndPrompts.filter((m) => m.checkType === ct)),
    finalBands: f.finalBands,
    releasedById: f.releasedBy.id,
    releasedByName: f.releasedBy.name,
    releasedAtUtc: f.releasedAt,
    releasedAtSgt: sgtStamp(f.releasedAt),
  });
}

// ------------------------------------------------------------------ final bands (stub until M2)

const BAND_RANK: Record<Band, number> = { fail: 0, review: 1, pass: 2, na: 3 };

/**
 * Final band of each check and overall, after overrides.
 *
 * STUB until M2's effective-band rule (FR-SCORE-07, packages/domain/src/scoring, #8) merges; switch
 * to it then. Here: a check with an N/A run is `na`; otherwise the latest override's band, else the
 * latest result's band; a check with neither is `na`. Overall is the lowest band that is not N/A,
 * or `na` when every check is N/A.
 */
export function provisionalFinalBands(input: {
  results: readonly { checkType: CheckType; band: Exclude<Band, "na">; at: string }[];
  overrides: readonly { checkType: CheckType; toBand: Band; at: string }[];
  naChecks: readonly CheckType[];
}): Record<CheckType | "overall", Band> {
  const latest = <T extends { checkType: CheckType; at: string }>(rows: readonly T[], ct: CheckType) =>
    rows.filter((r) => r.checkType === ct).sort((a, b) => b.at.localeCompare(a.at))[0];
  const per = Object.fromEntries(
    CHECK_TYPES.map((ct) => [
      ct,
      input.naChecks.includes(ct) ? "na" : (latest(input.overrides, ct)?.toBand ?? latest(input.results, ct)?.band ?? "na"),
    ]),
  ) as Record<CheckType, Band>;
  const scored = CHECK_TYPES.map((ct) => per[ct]).filter((b) => b !== "na");
  const overall = scored.length ? scored.reduce((a, b) => (BAND_RANK[b] < BAND_RANK[a] ? b : a)) : "na";
  return { ...per, overall };
}

// ------------------------------------------------------------------ export package (FR-REL-05)

export interface ExportFile {
  /** R2 key under `exports/{releaseId}/`. */
  key: string;
  fileName: string;
  contentType: string;
}

/** A file name safe for a key and a download: lowercase letters, digits, dots and dashes. */
export function safeFileName(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/-+\./g, ".").replace(/^[-.]+|-+$/g, "");
  return s || "released-file";
}

/** The three files of the export: the released file, the manifest as JSON and a readable HTML summary. */
export function exportFiles(releaseId: string, displayId: string, originalName: string, mime: string): Record<"asset" | "manifest" | "summary", ExportFile> {
  const dir = `exports/${releaseId}`;
  const asset = safeFileName(originalName);
  return {
    asset: { key: `${dir}/${asset}`, fileName: asset, contentType: mime },
    manifest: { key: `${dir}/${displayId}-manifest.json`, fileName: `${displayId}-manifest.json`, contentType: "application/json" },
    summary: { key: `${dir}/${displayId}-summary.html`, fileName: `${displayId}-summary.html`, contentType: "text/html; charset=utf-8" },
  };
}

/** A decision as the summary lists it. Comments are the reviewers' words; no claim text, no artwork. */
export interface SummaryDecision {
  displayId: string;
  kind: DecisionKind;
  actorName: string;
  at: string;
  checkType: CheckType | null;
  toBand: Band | null;
  comment: string | null;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The readable summary for the print vendor: the manifest and the decisions, every value escaped. */
export function renderSummaryHtml(m: ReleaseManifest, decisions: readonly SummaryDecision[]): string {
  const e = (v: string | number) => escapeHtml(String(v));
  const row = (k: string, v: string | number) => `<tr><th scope="row">${e(k)}</th><td>${e(v)}</td></tr>`;
  const checks = CHECK_TYPES.map(
    (ct) =>
      `<tr><td>${e(ct)}</td><td>${e(m.packsPerCheck[ct])}</td><td>${e(
        m.modelsAndPrompts.filter((x) => x.checkType === ct).map((x) => `${x.modelId} / ${x.promptVersion}`).join(", ") || "—",
      )}</td><td>${e(m.finalBands[ct].toUpperCase())}</td></tr>`,
  ).join("");
  const decisionRows = decisions
    .map(
      (d) =>
        `<tr><td>${e(d.displayId)}</td><td>${e(d.kind)}</td><td>${e(d.checkType ?? "—")}${d.toBand ? ` → ${e(d.toBand.toUpperCase())}` : ""}</td><td>${e(d.actorName)}</td><td>${e(sgtStamp(d.at))}</td><td>${e(d.comment ?? "")}</td></tr>`,
    )
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${e(m.displayId)} release summary</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#111}table{border-collapse:collapse;margin:0 0 1.5rem}th,td{border:1px solid #ccc;padding:.3rem .6rem;text-align:left;vertical-align:top}code{font-size:.85em}</style>
</head>
<body>
<h1>${e(m.displayId)} · ${e(m.assetDisplayId)} v${e(m.versionNo)}</h1>
<table>
${row("Campaign", m.campaignName)}
${row("Asset", `${m.assetDisplayId} ${m.assetName}`)}
${row("Version", `v${m.versionNo}`)}
<tr><th scope="row">File SHA-256</th><td><code>${e(m.fileSha256)}</code></td></tr>
${row("File", `${m.mime}, ${m.sizeBytes} bytes`)}
${row("Approval", `${m.approvalDisplayId} by ${m.approvingCheckerName}`)}
${row("Overall", m.finalBands.overall.toUpperCase())}
${row("Released by", m.releasedByName)}
${row("Released at", `${m.releasedAtSgt} (${m.releasedAtUtc})`)}
</table>
<h2>Checks</h2>
<table><thead><tr><th>Check</th><th>Rule pack</th><th>Model / prompt</th><th>Final band</th></tr></thead><tbody>${checks}</tbody></table>
<h2>Decisions</h2>
<table><thead><tr><th>Id</th><th>Decision</th><th>Check</th><th>By</th><th>When</th><th>Comment</th></tr></thead><tbody>${decisionRows || `<tr><td colspan="6">None</td></tr>`}</tbody></table>
</body>
</html>
`;
}
