// Owner: M4 (Ownership.md). Screens of the release module (UX-UI.md §6.4: SCR-15, 16).
import { Rocket } from "lucide-react";
import { defineScreens } from "../../app/screen";
import { hasRoleAnywhere } from "../../lib/permissions";
import { ReleaseDetailPage } from "./ReleaseDetailPage";
import { ReleasesPage } from "./ReleasesPage";

export default defineScreens([
  {
    id: "SCR-15",
    path: "/releases",
    title: "Releases",
    Component: ReleasesPage,
    flag: "release.enabled",
    nav: { label: "Releases", icon: Rocket, order: 35, show: (s) => hasRoleAnywhere(s, "admin"), countKey: "releases" },
  },
  { id: "SCR-16", path: "/releases/:releaseId", title: "Release", Component: ReleaseDetailPage, flag: "release.enabled" },
]);
