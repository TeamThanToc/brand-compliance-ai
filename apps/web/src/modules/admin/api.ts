// Owner: M6 (Ownership.md). The admin slice of the data-access layer (UX-UI.md §6.6; FR-AUTH-04, FR-OPS-01, FR-OPS-03).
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
  listUsers: () => request("GET", "/api/admin/users"),
  issuePasswordResetLink: (userId) => request("POST", "/api/admin/users/" + encodeURIComponent(userId) + "/reset-link"),
  getAiUsageStatus: () => request("GET", "/api/admin/ai-usage"),
  runDeepHealthCheck: () => request("GET", "/api/health/deep"),
} : mockClient;
