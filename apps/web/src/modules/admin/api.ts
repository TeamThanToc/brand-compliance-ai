// Owner: M6 (Ownership.md). The admin slice of the data-access layer (UX-UI.md §6.6; FR-AUTH-04, FR-OPS-01, FR-OPS-03).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { request } from "../../data/http";
import { mockClient } from "../../data/mock";

export type AdminApi = Pick<
  DataAccessClient,
  | "getAiUsageStatus"
  | "runDeepHealthCheck"
  | "listUsers"
  | "issuePasswordResetLink"
>;

export const adminApi: AdminApi = import.meta.env.VITE_DATA_MODE === "http" ? {
  ...mockClient,
  getAiUsageStatus: () => request("GET", "/api/admin/ai-usage"),
} : mockClient;
