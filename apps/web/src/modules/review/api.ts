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

const [queueRoute, decisionRoute] = reviewRoutes;

export const reviewApi: ReviewApi = {
  listReviewQueue: import.meta.env.VITE_DATA_MODE === "http"
    ? (query) => request(queueRoute.method, queueRoute.path, { query })
    : mockClient.listReviewQueue,
  submitDecision: import.meta.env.VITE_DATA_MODE === "http"
    ? (versionId, input) => {
      const { idempotencyKey, evidenceFileName: _evidence, ...meta } = input;
      const body = new FormData();
      body.set("meta", JSON.stringify(meta));
      const path = decisionRoute.path.replace(":versionId", encodeURIComponent(versionId));
      return request(decisionRoute.method, path, { body, headers: { "Idempotency-Key": idempotencyKey } });
    }
    : mockClient.submitDecision,
  listEscalations: mockClient.listEscalations,
  getOverrideRateAnalytics: mockClient.getOverrideRateAnalytics,
};
