// Owner: Leader (Ownership.md). Copy deck (UX-UI.md §6.5): every fixed user-facing sentence lives here.
import type { ApiErrorCode, AuditOutcome, Band, CampaignStatus, Channel, CheckType, DecisionKind, EmailStatus, FindingKind, GuidelineStatus, Intent, NotificationKind, Role, RuleSeverity, RulePackStatus, RuleStatus, RunErrorCode, RunStatus, ScoreGate, VersionStatus } from "@bcai/contracts";

export const API_ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  VALIDATION_FAILED: "Check the highlighted fields and correct any missing or invalid values, then try again.",
  FILE_TYPE: 
    "This file is not a PNG, JPG or PDF, or its name does not match its contents. Upload a PNG, JPG or PDF file with the matching extension.",
  FILE_TOO_LARGE:
    "File exceeds the size limit for this upload (20 MB for assets, 10 MB for evidence, 5 MB for marks, 50 MB for guidelines).",
  TOO_MANY_PAGES:
    "This PDF exceeds the page limit (20 pages for assets, 200 pages for guidelines). Split or trim the document and re-upload.",
  HASH_MISMATCH: "File integrity verification failed during upload. Select the file again and retry the upload.",
  VERSION_IN_FLIGHT:
    "A version of this asset is already in draft, scoring, or review. Wait for it to settle or discard the draft first.",
  CAMPAIGN_INACTIVE:
    "This campaign is locked or archived. Uploads, submissions, and releases are paused until an Admin unlocks it.",
  NO_PACK_FOR_CHANNEL:
    "No published rule pack is mapped to this channel yet. Ask a campaign Admin to map a pack in Campaign Settings.",
  INVALID_TRANSITION: "This action is not available for the version's current status. Refresh the page to see the latest state.",
  STALE_VERSION: "Someone updated this version after your screen loaded. Reload to inspect the latest decisions before acting.",
  NOT_OVERRIDABLE: "This check cites a non-overridable rule. Reject the version or escalate to a campaign Admin instead.",
  GATE_BLOCKED:
    "Release was blocked because one or more release gates failed. Review the gate details below and resolve them before retrying.",
  SEPARATION_OF_DUTIES:
    "Separation of duties prevents you from deciding on a version you prepared or releasing a version you prepared or approved.",
  FORBIDDEN: "Your role does not permit this action. Contact a campaign Admin or org admin if you need access.",
  NOT_FOUND: "We could not find this item, or you are not a member of its campaign.",
  RATE_LIMITED: "Too many attempts in a short time. Wait a few minutes (15 minutes after repeated sign-in failures) and try again.",
  INTERNAL: "Something went wrong on our side. No changes were saved. Retry, or share the Request ID with your team.",
};

export const RUN_ERROR_MESSAGES: Record<RunErrorCode, string> = {
  timeout: "AI service did not answer within the time limit. Press Retry to run this check again.",
  rate_limited: "AI service rate limit reached during scoring. Wait briefly and press Retry.",
  provider_error: "AI service returned a temporary error. Press Retry when the service recovers.",
  invalid_output: "AI output did not match the required format after retry. Press Retry to run this check again.",
  upload_failed: "Could not transfer the file to the AI scoring service. Press Retry.",
  file_mismatch: "The stored file does not match the file that was uploaded. Upload the file again as a new version.",
  blocked: "AI could not assess this asset due to a safety refusal. Inspect the file or reject if unreadable.",
  quota_reached: "Daily AI quota reached. Wait for the daily reset or ask an org admin to switch provider, then press Retry.",
};

export const NOTICES = {
  uploadData:
    "Only fictional or public material. Files are sent to a third-party AI service whose free tier may use them to improve its products.",
  fsgScope: "FSG-03 formally covers digital media; applied to all channels by client decision.",
  signInCredentials: "Email or password is incorrect.",
  signInRateLimited: "Too many failed attempts. Wait 15 minutes before trying again.",
  invitationInvalid: "This invitation link is invalid or expired. Ask your campaign Admin for a new link.",
  invitationExistingAccount: "This email already has an account. Sign in with your current password, then join the campaign.",
  resetInvalid: "This reset link has expired or was already used. Ask an org admin for a new link.",
  narrowReview: "Review screen is designed for 1280 px or wider",
  narrowCompare: "Comparison view works best at 1280 px or wider",
  narrowRules: "Rule review works best at 1280 px or wider",
  quotaReached: (calls: number, cap: number) =>
    `Daily AI quota reached (${calls}/${cap}). New submissions fail with quota_reached until reset or provider switch.`,
  ruleMismatch: "Standard text does not match extracted PDF page text — verify before approving",
};

export const GATE_NAMES = ["Approved", "Latest", "Hash", "Active", "Pack", "Marks", "Separation"] as const;

export const GATE_MESSAGES = {
  1: () => "Version is not in Approved status.",
  2: (latestNo: number) => `v${latestNo} exists; only the latest version can be released.`,
  3: () => "Stored file checksum does not match the upload hash.",
  4: (status: CampaignStatus, endedOnSgt: string | null) =>
    status === "active"
      ? `Campaign ended on ${endedOnSgt} (Singapore time).`
      : `Campaign is ${status}; only an active campaign can release.${endedOnSgt ? ` It ended on ${endedOnSgt} (Singapore time).` : ""}`,
  5: (packRef: string) => `Rule pack ${packRef} was revoked after scoring.`,
  6: (markLabel: string, validUntilSgt: string) => `Allowed mark '${markLabel}' expired on ${validUntilSgt}.`,
  7: () => "Separation of duties: you prepared or approved this version.",
};

export const EMPTY = {
  campaigns: "You are not assigned to any campaigns yet. Ask your campaign Admin for an invitation.",
  assets: "No assets yet. Create the first asset to upload v1.",
  assetsFiltered: "No assets match these filters",
  versions: "No versions uploaded yet",
  reviewQueue: "No versions are waiting for your review right now.",
  escalations: "No open escalations.",
  releases: "No approved versions are waiting for release.",
  notifications: "You have no notifications yet.",
  activity: "No activity events match your filters.",
  analytics: "No reviewed decisions in this period.",
  claims: "No claims added. Add any quantified rate, fee, or promotional claim shown in the artwork.",
  history: "No history events yet.",
};

export const CONFIRM = {
  submit: (ref: string) => `Submit ${ref} for AI scoring? The submission record and claim register will be locked.`,
  discard: (ref: string) => `Discard draft ${ref}? This draft cannot be restored, and it will remain in version history.`,
  leaveUnsaved: "Your changes to the submission record are not saved yet. Leave this page and lose them?",
  approve: (ref: string) => `Approve ${ref}? Confirm that all manual checks are verified and no blocking issues remain.`,
  checkerReject: (ref: string) => `Reject ${ref}? This version is final; the Maker will need to upload a new version.`,
  adminReject: (ref: string) => `Reject approved version ${ref}? It cannot be released and the Maker will be notified.`,
  release: (ref: string) => `Release ${ref}? Release locks this version permanently and generates the print vendor manifest.`,
  revokePack: (ref: string) =>
    `Revoke ${ref}? New submissions on mapped channels and releases of versions scored with this pack will be blocked.`,
  archiveCampaign: (name: string) => `Archive ${name}? Archived campaigns are read-only and cannot be reopened.`,
  publishPack: (ref: string) => `Publish ${ref}? A published pack can never be edited; revoke it and publish a new version instead.`,
  issueReset: (name: string) => `Issue a password reset link for ${name}? The link is valid for 24 hours and can be used once.`,
};

export const DISABLED = {
  preparedThis: "You prepared this version",
  approvedThis: "You approved this version",
  escalated: "Blocked while escalated",
  notOverridable: "Cannot override: cites non-overridable rule",
  newerVersion: "A newer version exists",
  campaignLocked: "Campaign is locked — new assets disabled",
  campaignArchived: "Campaign is archived",
  campaignEnded: "Campaign has ended — new assets disabled",
  lastAdmin: "Cannot remove the last campaign Admin",
};

export const BAND_LABEL: Record<Band, string> = { pass: "PASS", review: "REVIEW", fail: "FAIL", na: "N/A" };

export const VERSION_STATUS_LABEL: Record<VersionStatus, string> = {
  draft: "Draft",
  discarded: "Discarded",
  scoring: "Scoring",
  scoring_failed: "Scoring failed",
  in_review: "In review",
  approved: "Approved",
  rejected: "Rejected",
  released: "Released",
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  pending: "Waiting",
  running: "Running",
  succeeded: "Done",
  failed: "Failed",
  na: "N/A",
};

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = { active: "Active", locked: "Locked", archived: "Archived" };

export const CHECK_LABEL: Record<CheckType, string> = { logo: "Foreign logos", brand: "Brand guidelines", mas: "MAS FSG-03" };
export const CHECK_NO: Record<CheckType, string> = { logo: "01", brand: "02", mas: "03" };
export const CHECK_ORDER: CheckType[] = ["logo", "brand", "mas"];

export const ROLE_LABEL: Record<Role | "org_admin" | "system", string> = {
  maker: "Maker",
  checker: "Checker",
  admin: "Admin",
  org_admin: "Org admin",
  system: "System",
};

export const CHANNEL_LABEL: Record<Channel, string> = { social: "social", web: "web", email: "email", print: "print", event: "event" };

export const INTENT_LABEL: Record<Intent, string> = {
  brand_identity: "Brand identity",
  education: "Education",
  product_offer: "Product offer",
  unclear: "Unclear",
};

export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  version_scored: "Scored",
  scoring_failed: "Scoring failed",
  version_rejected: "Rejected",
  version_escalated: "Escalated",
  escalation_resolved: "Escalation resolved",
  version_approved: "Approved",
  approval_superseded: "Superseded",
  version_released: "Released",
};

export const NOTIFICATION_TEXT = {
  scored: (ref: string, band: Band) => `${ref} finished scoring (${BAND_LABEL[band]}) and is ready for review.`,
  scoringFailed: (ref: string, summary: string) => `${ref} failed AI scoring (${summary}). Review and retry.`,
  rejected: (ref: string, actor: string, reason: string) => `${ref} was rejected by ${actor}: "${reason}"`,
  adminRejected: (ref: string, actor: string, reason: string) =>
    `${ref} (previously approved) was rejected by Admin ${actor}: "${reason}"`,
  escalated: (ref: string, actor: string) => `${ref} was escalated by ${actor} for Admin review.`,
  resolved: (ref: string, actor: string) => `Escalation on ${ref} was resolved by ${actor}.`,
  approved: (ref: string, actor: string, approvalId: string) =>
    `${ref} was approved by ${actor} (${approvalId}) and is ready for release.`,
  superseded: (asset: string, prevNo: number, newNo: number) => `Approved ${asset} v${prevNo} was superseded by new upload v${newNo}.`,
  released: (ref: string, releaseId: string, actor: string) => `${ref} was released (${releaseId}) by ${actor}. Export is ready.`,
};

export const PACK_STATUS_LABEL: Record<RulePackStatus, string> = { draft: "Draft", published: "Published", revoked: "Revoked" };
export const RULE_STATUS_LABEL: Record<RuleStatus, string> = { draft: "Draft", approved: "Approved", retired: "Retired" };
export const GUIDELINE_STATUS_LABEL: Record<GuidelineStatus, string> = {
  pending: "Pending",
  extracting: "Extracting",
  in_review: "In review",
  approved: "Approved",
  failed: "Failed",
};
export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = { pending: "Email pending", sent: "Email sent", failed: "Email failed", none: "No email" };
export const OUTCOME_LABEL: Record<AuditOutcome, string> = { ok: "OK", denied: "Denied", blocked: "Blocked" };
export const SEVERITY_LABEL: Record<RuleSeverity, string> = { blocking: "Blocking", major: "Major", minor: "Minor" };
export const FINDING_KIND_LABEL: Record<FindingKind, string> = {
  violation: "Violation",
  missing_evidence: "Missing evidence",
  manual_check: "Manual check",
  suspected_injection: "Suspected injection",
  unreadable: "Unreadable",
};
export const DECISION_LABEL: Record<DecisionKind, string> = {
  approve: "Approved",
  reject: "Rejected",
  override: "Override",
  escalate: "Escalated",
  resolve_escalation: "Escalation resolved",
  confirm_na: "N/A confirmed",
};
/** What each score gate means (AI-ML.md §4.3), shown beside an adjusted score (FR-SCORE-06). */
export const GATE_EXPLANATION: Record<ScoreGate, string> = {
  G1: "verified blocking finding, or a breach found by measuring or comparing (at most 30)",
  G2: "verified major finding (at most 70)",
  G3: "no fail without proof (at least 31)",
  G4: "missing evidence (at most 70)",
  G5: "manual check needed (at most 70)",
  G6: "low confidence (at most 70)",
  G7: "suspected injection (at most 70)",
};
