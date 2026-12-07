// Owner: M4 (Ownership.md). Screens of the history module (UX-UI.md §6.4: SCR-17, 18).
import { defineScreens } from "../../app/screen";
import { ActivityPage, VersionHistoryPage } from "./pages";

export default defineScreens([
  { id: "SCR-17", path: "/campaigns/:campaignId/assets/:assetId/versions/:versionId/history", title: "Version history", Component: VersionHistoryPage, flag: "history.enabled" },
  { id: "SCR-18", path: "/campaigns/:campaignId/activity", title: "Campaign activity", Component: ActivityPage, flag: "history.enabled" },
]);
