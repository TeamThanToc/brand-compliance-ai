// Owner: M4 (Ownership.md). The release slice of the data-access layer (UX-UI.md §6.6; FR-REL-01 … 07).
// `releaseHttp` calls the real routes (apps/api/src/modules/release/routes.ts). The prototype's
// in-browser fake server stays the default until the app runs with VITE_DATA_MODE=http; pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { mockClient } from "../../data/mock";
import { request } from "../../data/http";

export type ReleaseApi = Pick<
  DataAccessClient,
  | "listReleaseCandidates"
  | "listReleases"
  | "releaseVersion"
  | "getReleaseDetail"
>;

export const releaseHttp: ReleaseApi = {
  listReleaseCandidates: () => request("GET", "/api/releases/candidates"),
  listReleases: () => request("GET", "/api/releases"),
  releaseVersion: (versionId, idempotencyKey) =>
    request("POST", `/api/versions/${encodeURIComponent(versionId)}/release`, { headers: { "Idempotency-Key": idempotencyKey } }),
  getReleaseDetail: (releaseId) => request("GET", `/api/releases/${encodeURIComponent(releaseId)}`),
};

export const releaseApi: ReleaseApi = import.meta.env.VITE_DATA_MODE === "http" ? releaseHttp : mockClient;
