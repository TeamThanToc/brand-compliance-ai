// Owner: M2 (Ownership.md). Screens of the scoring module (UX-UI.md §6.4: SCR-10).
import { defineScreens } from "../../app/screen";
import { VersionPage } from "./VersionPage";

export default defineScreens([
  { id: "SCR-10", path: "/campaigns/:campaignId/assets/:assetId/versions/:versionId", title: "Version", Component: VersionPage, flag: "scoring.enabled" },
]);
