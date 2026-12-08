// Owner: M3 (Ownership.md). The review slice of the data-access layer (UX-UI.md §6.6; FR-REVIEW-01 … 10).
// The queue has a server route. Decision, escalation and analytics stay on fixtures during the rollout.
import { reviewRoutes } from "@bcai/contracts";
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { request } from "../../data/http";
import { mockClient } from "../../data/mock";

export type ReviewApi = Pick<
  DataAccessClient,
  | "listReviewQueue"
  | "submitDecision"
  | "listEscalations"
  | "getOverrideRateAnalytics"
>;

const [queueRoute] = reviewRoutes;

export const reviewApi: ReviewApi = {
  listReviewQueue: import.meta.env.VITE_DATA_MODE === "http"
    ? (query) => request(queueRoute.method, queueRoute.path, { query })
    : mockClient.listReviewQueue,
  submitDecision: mockClient.submitDecision,
  listEscalations: mockClient.listEscalations,
  getOverrideRateAnalytics: mockClient.getOverrideRateAnalytics,
};
