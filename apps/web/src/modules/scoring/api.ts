// Owner: M2 (Ownership.md). The scoring slice of the data-access layer (UX-UI.md §6.6; FR-SCORE-09 … 13).
// `scoringHttp` calls the real routes (apps/api/src/modules/scoring/routes.ts). The prototype's in-browser fake
// server stays the default until the app runs with VITE_DATA_MODE=http; pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { mockClient } from "../../data/mock";
import { request } from "../../data/http";

export type ScoringApi = Pick<
  DataAccessClient,
  | "getScoringProgress"
  | "retryScoring"
>;

export const scoringHttp: ScoringApi = {
  getScoringProgress: (versionId) => request("GET", `/api/versions/${encodeURIComponent(versionId)}/progress`),
  retryScoring: (versionId) =>
    request("POST", `/api/versions/${encodeURIComponent(versionId)}/retry`, { headers: { "Idempotency-Key": crypto.randomUUID() } }),
};

export const scoringApi: ScoringApi = import.meta.env.VITE_DATA_MODE === "http" ? scoringHttp : mockClient;
