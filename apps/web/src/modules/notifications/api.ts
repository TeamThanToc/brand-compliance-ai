// Owner: M5 (Ownership.md). The notifications slice of the data-access layer (UX-UI.md §6.6; FR-NOTIF-01).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { request } from "../../data/http";
import { mockClient } from "../../data/mock";

export type NotificationsApi = Pick<
  DataAccessClient,
  | "listNotifications"
  | "markNotificationRead"
>;

export const notificationsApi: NotificationsApi = import.meta.env.VITE_DATA_MODE === "http" ? {
  listNotifications: () => request("GET", "/api/notifications"),
  markNotificationRead: (id) => request("POST", `/api/notifications/${encodeURIComponent(id)}/read`),
} : mockClient;
