// Owner: M5 (Ownership.md). In-app notifications; email sending is a side effect, not a route.
import { z } from "zod";
import { allow, defineRoutes } from "../route.js";
import { IdSchema } from "../schemas/common.js";
import { NotificationSchema } from "../schemas/notifications.js";

export const notificationRoutes = defineRoutes([
  {
    operationId: "listNotifications",
    method: "GET",
    path: "/api/notifications",
    owner: "M5",
    fr: ["FR-NOTIF-01"],
    screens: ["SCR-19"],
    access: allow.signedIn,
    success: {
      status: 200,
      schema: z.object({ items: z.array(NotificationSchema), unreadCount: z.number().int().nonnegative() }),
    },
    errors: [],
  },
  {
    operationId: "markNotificationRead",
    method: "POST",
    path: "/api/notifications/:notificationId/read",
    owner: "M5",
    fr: ["FR-NOTIF-01"],
    screens: ["SCR-19"],
    access: allow.signedIn,
    params: z.object({ notificationId: IdSchema }),
    success: { status: 200, schema: NotificationSchema },
    errors: [],
  },
]);
