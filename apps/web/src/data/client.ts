// Owner: Leader (Ownership.md). The one DataAccessClient pages call (UX-UI.md §6.6), composed from each
// module's slice. Query keys start with the module name; a mutation invalidates the keys it changes (ADR-060).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { adminApi } from "../modules/admin/api";
import { assetsApi } from "../modules/assets/api";
import { authApi } from "../modules/auth/api";
import { campaignsApi } from "../modules/campaigns/api";
import { historyApi } from "../modules/history/api";
import { notificationsApi } from "../modules/notifications/api";
import { releaseApi } from "../modules/release/api";
import { reviewApi } from "../modules/review/api";
import { rulesApi } from "../modules/rules/api";
import { scoringApi } from "../modules/scoring/api";

const pick = <K extends keyof DataAccessClient>(slice: Pick<DataAccessClient, K>, keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, (slice[k] as (...a: unknown[]) => unknown).bind(slice)])) as Pick<DataAccessClient, K>;

export const api: DataAccessClient = {
  ...pick(authApi, ["getSession", "signIn", "signOut", "getInvitation", "acceptInvitation", "validateResetToken", "resetPassword"]),
  ...pick(campaignsApi, [
    "listCampaigns",
    "createCampaign",
    "getCampaignOverview",
    "updateCampaign",
    "listCampaignMembers",
    "inviteMember",
    "updateMemberRoles",
    "listCampaignPacks",
    "setCampaignPack",
    "listAllowedMarks",
    "createAllowedMark",
    "endAllowedMark",
  ]),
  ...pick(notificationsApi, ["listNotifications", "markNotificationRead"]),
  ...pick(assetsApi, [
    "createAsset",
    "getAssetWithVersions",
    "uploadVersion",
    "getVersionDetail",
    "getVersionFileUrl",
    "updateSubmissionRecord",
    "addClaim",
    "updateClaim",
    "deleteClaim",
    "submitVersion",
    "discardDraft",
    "getVersionComparison",
  ]),
  ...pick(scoringApi, ["getScoringProgress", "retryScoring"]),
  ...pick(reviewApi, ["listReviewQueue", "submitDecision", "listEscalations", "getOverrideRateAnalytics"]),
  ...pick(releaseApi, ["listReleaseCandidates", "listReleases", "releaseVersion", "getReleaseDetail"]),
  ...pick(historyApi, ["listVersionHistory", "listCampaignActivity"]),
  ...pick(rulesApi, [
    "listGuidelines",
    "uploadGuideline",
    "listGuidelineRules",
    "updateRuleDraft",
    "approveRule",
    "retireRule",
    "listRulePacks",
    "publishRulePack",
    "revokeRulePack",
  ]),
  ...pick(adminApi, ["getAiUsageStatus", "runDeepHealthCheck", "listUsers", "issuePasswordResetLink"]),
};

/** True while any module is served by the in-browser fake server (shows the demo controls). */
export const MOCK_MODE = import.meta.env.VITE_DATA_MODE !== "http";
