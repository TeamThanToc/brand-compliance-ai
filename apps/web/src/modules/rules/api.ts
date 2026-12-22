// Owner: M6 (Ownership.md). The rules slice of the data-access layer (UX-UI.md §6.6; FR-RULE-01 … 06).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { Guideline } from "@bcai/contracts";
import { request } from "../../data/http";
import { getFile, mockClient, putFile } from "../../data/mock";

export type RulesApi = Pick<
  DataAccessClient,
  | "listGuidelines"
  | "uploadGuideline"
  | "listGuidelineRules"
  | "updateRuleDraft"
  | "approveRule"
  | "retireRule"
  | "listRulePacks"
  | "publishRulePack"
  | "revokeRulePack"
>;

const rulePath = (ruleId: string) => "/api/admin/rules/" + encodeURIComponent(ruleId);
const http = import.meta.env.VITE_DATA_MODE === "http";
export const rulesApi: RulesApi = http ? {
  ...mockClient,
  listGuidelines: () => request("GET", "/api/admin/guidelines"),
  listGuidelineRules: (guidelineId) => request("GET", "/api/admin/guidelines/" + encodeURIComponent(guidelineId) + "/rules"),
  updateRuleDraft: (ruleId, json) => request("PATCH", rulePath(ruleId), { json }),
  approveRule: (ruleId, json) => request("POST", rulePath(ruleId) + "/approve", { json }),
  retireRule: (ruleId) => request("POST", rulePath(ruleId) + "/retire"),
  listRulePacks: () => request("GET", "/api/admin/rule-packs"),
  publishRulePack: (json) => request("POST", "/api/admin/rule-packs", { json }),
  revokeRulePack: (packId, reason) => request("POST", "/api/admin/rule-packs/" + encodeURIComponent(packId) + "/revoke", { json: { reason } }),
} : mockClient;

type GuidelineUpload = Parameters<RulesApi["uploadGuideline"]>[0];

export async function uploadGuidelineFile(file: File, input: GuidelineUpload): ReturnType<RulesApi["uploadGuideline"]> {
  await keepGuidelineFile(input.sha256, file);
  if (!http) return mockClient.uploadGuideline(input);

  const body = new FormData();
  const { fileName: _fileName, ...meta } = input;
  body.set("meta", JSON.stringify(meta));
  body.set("file", file.type === "application/pdf" ? file : new File([file], file.name, { type: "application/pdf" }));
  return request("POST", "/api/admin/guidelines", { body });
}

/**
 * Keeps an uploaded guideline PDF in this browser too, so the prototype (no server) can show it beside each rule.
 */
export const keepGuidelineFile = (sha256: string, file: Blob): Promise<void> => putFile(sha256, file);

/**
 * The guideline PDF for SCR-21. With the API it is read from the file store, so it opens on any device
 * (FR-RULE-04, ADR-067); the prototype uses the copy kept in this browser or the fictional samples.
 */
export async function guidelineFileUrl(g: Pick<Guideline, "id" | "sha256" | "code">): Promise<string | null> {
  if (http) {
    const res = await fetch("/api/admin/guidelines/" + encodeURIComponent(g.id) + "/file", { credentials: "same-origin" });
    if (res.ok) return URL.createObjectURL(await res.blob());
  }
  const blob = await getFile(g.sha256);
  if (blob) return URL.createObjectURL(blob);
  if (g.code.startsWith("NF-BG")) return "/samples/guideline-nf-bg.pdf";
  if (g.code.startsWith("FSG")) return "/samples/guideline-fsg03.pdf";
  return null;
}
