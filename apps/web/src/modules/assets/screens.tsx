// Owner: M1 (Ownership.md). Screens of the assets module (UX-UI.md §6.4: SCR-07, 08, 09, 11).
import { defineScreens } from "../../app/screen";
import { AssetPage } from "./AssetPage";
import { ComparePage } from "./ComparePage";
import { DraftPage } from "./DraftPage";
import { UploadPage } from "./UploadPage";

const base = "/campaigns/:campaignId/assets/:assetId";

export default defineScreens([
  { id: "SCR-07", path: base, title: "Asset", Component: AssetPage, flag: "assets.enabled" },
  { id: "SCR-08", path: `${base}/upload`, title: "Upload new version", Component: UploadPage, flag: "assets.enabled" },
  { id: "SCR-09", path: `${base}/versions/:versionId/draft`, title: "Draft editor", Component: DraftPage, flag: "assets.enabled" },
  { id: "SCR-11", path: `${base}/versions/:versionId/compare`, title: "Version comparison", Component: ComparePage, flag: "assets.enabled" },
]);
