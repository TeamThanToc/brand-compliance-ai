// Owner: M5 (Ownership.md). Screens of the campaigns module (UX-UI.md §6.4: SCR-04 … 06).
import { House } from "lucide-react";
import { defineScreens } from "../../app/screen";
import { HomePage } from "./HomePage";
import { CampaignOverviewPage } from "./OverviewPage";
import { CampaignSettingsPage } from "./SettingsPage";

export default defineScreens([
  { id: "SCR-04", path: "/", title: "Home", Component: HomePage, nav: { label: "Home", icon: House, order: 0, show: () => true } },
  { id: "SCR-05", path: "/campaigns/:campaignId", title: "Campaign overview", Component: CampaignOverviewPage, flag: "campaigns.enabled" },
  { id: "SCR-06", path: "/campaigns/:campaignId/settings", title: "Campaign settings", Component: CampaignSettingsPage, flag: "campaigns.enabled" },
]);
