// Owner: M3 (Ownership.md). The review slice of the data-access layer (UX-UI.md §6.6; FR-REVIEW-01 … 10).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { mockClient } from "../../data/mock";

export type ReviewApi = Pick<
  DataAccessClient,
  | "listReviewQueue"
  | "submitDecision"
  | "listEscalations"
  | "getOverrideRateAnalytics"
>;

export const reviewApi: ReviewApi = mockClient;
