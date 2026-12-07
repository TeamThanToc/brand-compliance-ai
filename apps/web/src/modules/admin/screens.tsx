// Owner: M6 (Ownership.md). Screens of the admin module (UX-UI.md §6.4: SCR-24, 25).
import { Gauge, Users } from "lucide-react";
import { defineScreens } from "../../app/screen";
import { isOrgAdmin } from "../../lib/permissions";
import { AiUsagePage, UsersPage } from "./pages";

export default defineScreens([
  { id: "SCR-24", path: "/admin/ai-usage", title: "AI usage", Component: AiUsagePage, flag: "admin.enabled", nav: { label: "AI usage", icon: Gauge, order: 60, show: isOrgAdmin } },
  { id: "SCR-25", path: "/admin/users", title: "Users", Component: UsersPage, flag: "admin.enabled", nav: { label: "Users", icon: Users, order: 65, show: isOrgAdmin } },
]);
