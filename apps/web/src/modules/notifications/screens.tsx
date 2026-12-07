// Owner: M5 (Ownership.md). Screens of the notifications module (UX-UI.md §6.4: SCR-19).
import { defineScreens } from "../../app/screen";
import { NotificationsPage } from "./NotificationsPage";

export default defineScreens([{ id: "SCR-19", path: "/notifications", title: "Notifications", Component: NotificationsPage, flag: "notifications.enabled" }]);
