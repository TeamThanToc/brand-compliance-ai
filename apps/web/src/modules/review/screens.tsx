// Owner: M3 (Ownership.md). Screens of the review module (UX-UI.md §6.4: SCR-12, 13, 14, 23).
import { ChartColumn, Flag, Inbox } from "lucide-react";
import { defineScreens } from "../../app/screen";
import { can, hasRoleAnywhere, isOrgAdmin } from "../../lib/permissions";
import { EscalationsPage } from "./EscalationsPage";
import { OverridesPage } from "./OverridesPage";
import { QueuePage } from "./QueuePage";
import { ReviewPage } from "./ReviewPage";

export default defineScreens([
  {
    id: "SCR-12",
    path: "/review-queue",
    title: "Review queue",
    Component: QueuePage,
    flag: "review.enabled",
    nav: { label: "Review queue", icon: Inbox, order: 10, show: (s) => hasRoleAnywhere(s, "checker"), countKey: "reviewQueue" },
  },
  { id: "SCR-13", path: "/campaigns/:campaignId/assets/:assetId/versions/:versionId/review", title: "Review", Component: ReviewPage, flag: "review.enabled" },
  {
    id: "SCR-14",
    path: "/escalations",
    title: "Escalations",
    Component: EscalationsPage,
    flag: "review.enabled",
    nav: { label: "Escalations", icon: Flag, order: 30, show: (s) => hasRoleAnywhere(s, "admin"), countKey: "escalations" },
  },
  {
    id: "SCR-23",
    path: "/analytics/overrides",
    title: "Override rate",
    Component: OverridesPage,
    flag: "review.enabled",
    nav: { label: "Override rate", icon: ChartColumn, order: 40, show: (s) => isOrgAdmin(s) || Object.keys(s.campaignRoles).some((c) => can(s, "overrides.view", c)) },
  },
]);
