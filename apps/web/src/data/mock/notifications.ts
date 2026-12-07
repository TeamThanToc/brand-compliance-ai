// Owner: M5 (Ownership.md). Prototype stand-in for the notification routes (FR-NOTIF-01, SCR-19).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { call, fail, nowIso, requireUser } from "./core";

export const notificationsMock: Pick<DataAccessClient, "listNotifications" | "markNotificationRead"> = {
  listNotifications: () =>
    call((s) => {
      const u = requireUser(s);
      const items = s.notifications.filter((n) => n.userId === u.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items, unreadCount: items.filter((n) => !n.readAt).length };
    }, 80),

  markNotificationRead: (notificationId) =>
    call((s) => {
      const u = requireUser(s);
      const n = s.notifications.find((x) => x.id === notificationId && x.userId === u.id);
      if (!n) fail("NOT_FOUND");
      n.readAt ??= nowIso();
      return n;
    }, 80),
};
