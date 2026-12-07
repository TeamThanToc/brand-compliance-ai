// Owner: M6 (Ownership.md). Screens of the rules module (UX-UI.md §6.4: SCR-20, 21, 22).
import { BookOpen, Package } from "lucide-react";
import { defineScreens } from "../../app/screen";
import { isOrgAdmin } from "../../lib/permissions";
import { GuidelinesPage } from "./GuidelinesPage";
import { RulePacksPage } from "./RulePacksPage";
import { RulesPage } from "./RulesPage";

export default defineScreens([
  {
    id: "SCR-20",
    path: "/admin/guidelines",
    title: "Guidelines",
    Component: GuidelinesPage,
    flag: "rules.enabled",
    nav: { label: "Guidelines", icon: BookOpen, order: 50, show: isOrgAdmin },
  },
  { id: "SCR-21", path: "/admin/guidelines/:guidelineId/rules", title: "Rule review", Component: RulesPage, flag: "rules.enabled" },
  {
    id: "SCR-22",
    path: "/admin/rule-packs",
    title: "Rule packs",
    Component: RulePacksPage,
    flag: "rules.enabled",
    nav: { label: "Rule packs", icon: Package, order: 55, show: isOrgAdmin },
  },
]);
