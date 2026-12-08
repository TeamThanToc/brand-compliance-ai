import { Hono } from "hono";
import { notificationRoutes } from "@bcai/contracts";
import type { AppEnv } from "../../env.js";
import { bindModuleRoute } from "../roles/bind.js";
import { createInbox } from "./inbox.js";

const app = new Hono<AppEnv>();
type NotificationRoute = (typeof notificationRoutes)[number];
const route = <Id extends NotificationRoute["operationId"]>(operationId: Id) =>
  notificationRoutes.find((r): r is Extract<NotificationRoute, { operationId: Id }> => r.operationId === operationId)!;
const list = route("listNotifications");
const markRead = route("markNotificationRead");
bindModuleRoute(app, list, "notifications.enabled", (db, actor) => createInbox(db).list(actor));
bindModuleRoute(app, markRead, "notifications.enabled", (db, actor, { params }) =>
  createInbox(db).markRead(actor, params.notificationId));
export default app;
