// Owner: M1 (Ownership.md). The assets slice of the data-access layer (UX-UI.md §6.6; FR-ASSET-01 … 09).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { request } from "../../data/http";
import { mockClient, putFile } from "../../data/mock";

export type AssetsApi = Pick<
  DataAccessClient,
  | "createAsset"
  | "getAssetWithVersions"
  | "uploadVersion"
  | "getVersionDetail"
  | "getVersionFileUrl"
  | "updateSubmissionRecord"
  | "addClaim"
  | "updateClaim"
  | "deleteClaim"
  | "submitVersion"
  | "discardDraft"
  | "getVersionComparison"
>;

const http = import.meta.env.VITE_DATA_MODE === "http";
const versionRoute = (versionId: string) => "/api/versions/" + encodeURIComponent(versionId);

export const assetsApi: AssetsApi = http ? {
  ...mockClient,
  getAssetWithVersions: (campaignId, assetId) =>
    request("GET", "/api/campaigns/" + encodeURIComponent(campaignId) + "/assets/" + encodeURIComponent(assetId)),
  getVersionDetail: (versionId) => request("GET", versionRoute(versionId)),
  getVersionComparison: (versionId) => request("GET", versionRoute(versionId) + "/compare"),
  getVersionFileUrl: (versionId, kind = "inline") =>
    request("GET", versionRoute(versionId) + "/file-url", { query: { kind } }),
  updateSubmissionRecord: (versionId, json) => request("PATCH", versionRoute(versionId) + "/record", { json }),
  addClaim: (versionId, input) => uploadClaim(versionId, input),
  updateClaim: (versionId, claimId, json) =>
    request("PATCH", versionRoute(versionId) + "/claims/" + encodeURIComponent(claimId), { json }),
  deleteClaim: (versionId, claimId) => request("DELETE", versionRoute(versionId) + "/claims/" + encodeURIComponent(claimId)),
  submitVersion: (versionId, idempotencyKey, measurements) => request("POST", versionRoute(versionId) + "/submit", {
    headers: { "Idempotency-Key": idempotencyKey },
    json: { measurements: measurements ?? [] },
  }),
  discardDraft: (versionId, reason) => request("POST", versionRoute(versionId) + "/discard", { json: { reason } }),
} : mockClient;

type UploadInput = Parameters<AssetsApi["uploadVersion"]>[1];

export async function uploadVersionFile(assetId: string, file: Blob, input: UploadInput): ReturnType<AssetsApi["uploadVersion"]> {
  if (!http) {
    await putFile(input.sha256, file);
    return mockClient.uploadVersion(assetId, input);
  }
  return request("POST", "/api/assets/" + encodeURIComponent(assetId) + "/versions", {
    body: file,
    headers: {
      "Content-Type": input.mime,
      "X-File-Name": encodeURIComponent(input.fileName),
      "X-File-SHA256": input.sha256,
      "X-Page-Count": String(input.pageCount),
      "Idempotency-Key": input.idempotencyKey,
    },
  });
}

type AddClaimInput = Parameters<AssetsApi["addClaim"]>[1];

export function uploadClaim(versionId: string, input: AddClaimInput, file?: File | null): ReturnType<AssetsApi["addClaim"]> {
  if (!http) return mockClient.addClaim(versionId, input);
  const form = new FormData();
  const { sourceFileName: _fileName, ...meta } = input;
  form.set("meta", JSON.stringify(meta));
  if (file) form.set("file", file);
  return request("POST", versionRoute(versionId) + "/claims", { body: form });
}

/** Fictional Nera sample files the prototype offers on the upload screen (ADR-022). */
export const DEMO_SAMPLES = [
  { key: "standee-pass", fileName: "(Standee) banners.pdf", label: "Standee — clean" },
  { key: "standee-fail", fileName: "(Standee) banners - FAIL 3 checks.pdf", label: "Standee — fails 3 checks" },
  { key: "brochure-pass", fileName: "brochures.pdf", label: "Brochure — clean" },
  { key: "brochure-fail", fileName: "brochures - FAIL 3 checks.pdf", label: "Brochure — fails 3 checks" },
  { key: "carousel-pass", fileName: "(Carousel) social posts - Nera Finance.pdf", label: "Carousel — clean" },
  { key: "carousel-fail", fileName: "(Carousel) social posts - FAIL 3 checks.pdf", label: "Carousel — fails 3 checks" },
  { key: "artwork-pass", fileName: "Campaign artwork.pdf", label: "Campaign artwork — clean" },
  { key: "artwork-fail", fileName: "Campaign artwork - FAIL 3 checks.pdf", label: "Campaign artwork — fails 3 checks" },
] as const;
