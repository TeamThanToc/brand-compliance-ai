// Owner: M2 (Ownership.md). The scoring slice of the data-access layer (UX-UI.md §6.6; FR-SCORE-09 … 13).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { mockClient } from "../../data/mock";

export type ScoringApi = Pick<
  DataAccessClient,
  | "getScoringProgress"
  | "retryScoring"
>;

export const scoringApi: ScoringApi = mockClient;
