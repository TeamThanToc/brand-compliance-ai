// Owner: M3 (Ownership.md). The review slice of the data-access layer (UX-UI.md §6.6).
import { reviewRoutes } from "@bcai/contracts";
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { request } from "../../data/http";
import { mockClient } from "../../data/mock";
import { sha256File } from "../../lib/sha256";

type DecisionInput = Parameters<DataAccessClient["submitDecision"]>[1] & { evidenceFile?: File };
export type ReviewApi = Pick<DataAccessClient, "listReviewQueue" | "listEscalations" | "getOverrideRateAnalytics"> & {
  submitDecision(versionId: string, input: DecisionInput): ReturnType<DataAccessClient["submitDecision"]>;
};

const [queueRoute, decisionRoute, escalationsRoute, analyticsRoute] = reviewRoutes;

export const reviewApi: ReviewApi = import.meta.env.VITE_DATA_MODE !== "http" ? mockClient : {
  listReviewQueue: (query) => request(queueRoute.method, queueRoute.path, { query }),
  listEscalations: () => request(escalationsRoute.method, escalationsRoute.path),
  getOverrideRateAnalytics: (query) => request(analyticsRoute.method, analyticsRoute.path, { query }),
  submitDecision: async (versionId, input) => {
    const { idempotencyKey, evidenceFile, evidenceFileName: _fileName, ...meta } = input;
    const body = new FormData();
    body.set("meta", JSON.stringify(meta));
    const headers: Record<string, string> = { "Idempotency-Key": idempotencyKey };
    if (evidenceFile) {
      headers["X-File-SHA256"] = await sha256File(evidenceFile);
      body.set("file", evidenceFile, evidenceFile.name);
    }
    const path = decisionRoute.path.replace(":versionId", encodeURIComponent(versionId));
    return request(decisionRoute.method, path, { body, headers });
  },
};
