// Owner: M1 (Ownership.md). The assets slice of the data-access layer (UX-UI.md §6.6; FR-ASSET-01 … 09).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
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

export const assetsApi: AssetsApi = mockClient;

/**
 * Hands the chosen file's bytes to the store before `uploadVersion` (FR-ASSET-01). The fake server keeps
 * them in IndexedDB so the viewer shows the real artwork; the HTTP slice sends them in the upload request.
 */
export const keepUploadedFile = (sha256: string, file: Blob): Promise<void> => putFile(sha256, file);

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
