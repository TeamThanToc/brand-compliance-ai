// Owner: M4 (Ownership.md). Names of history actions (FR-HIST-01, Data.md §3.5).
// One list so every slot writes the same names and the history view (FR-HIST-02) can label them.
// Names match fixtures/data/audit-events.json and the prototype's mock API.

/** Actions that change state, in the order of FR-HIST-01 "Actions recorded". */
export const AUDIT_ACTIONS = [
  // Access and campaigns (M5, M6)
  "MEMBER_INVITED",
  "INVITATION_CREATED",
  "INVITATION_ACCEPTED",
  "MEMBER_ROLES_CHANGED",
  "CAMPAIGN_CREATED",
  "CAMPAIGN_UPDATED",
  "CAMPAIGN_STATUS_CHANGED",
  "PACK_MAPPED",
  "MARK_ADDED",
  "MARK_ENDED",
  // Assets and versions (M1)
  "ASSET_CREATED",
  "VERSION_UPLOADED",
  "SUBMISSION_UPDATED",
  "RECORD_EDITED",
  "CLAIM_ADDED",
  "CLAIM_UPDATED",
  "CLAIM_REMOVED",
  "VERSION_SUBMITTED",
  "VERSION_DISCARDED",
  "DRAFT_DISCARDED",
  "FILE_DOWNLOADED",
  "APPROVAL_SUPERSEDED",
  // Scoring (M2)
  "RUN_CREATED",
  "RUN_REUSED",
  "RUN_SUCCEEDED",
  "RUN_FAILED",
  "RUN_NA",
  "VERSION_SCORED",
  "SCORING_FAILED",
  "VERSION_SCORING_FAILED",
  "SCORING_RETRIED",
  // Review (M3)
  "VERSION_APPROVED",
  "VERSION_REJECTED",
  "CHECK_OVERRIDDEN",
  "VERSION_ESCALATED",
  "ESCALATION_RESOLVED",
  "NA_CONFIRMED",
  "ADMIN_REJECTED_APPROVED",
  // Release (M4)
  "VERSION_RELEASED",
  "RELEASE_BLOCKED",
  "RELEASE_EXPORTED",
  // Rules (M6)
  "GUIDELINE_UPLOADED",
  "GUIDELINE_EXTRACTED",
  "GUIDELINE_EXTRACTION_FAILED",
  "RULE_CLASSIFIED",
  "RULE_TEXT_CORRECTED",
  "RULE_APPROVED",
  "RULE_RETIRED",
  "PACK_PUBLISHED",
  "PACK_REVOKED",
  // Sign-in and operations (M6, Leader)
  "SIGNED_IN",
  "SIGNED_OUT",
  "PASSWORD_RESET_ISSUED",
  "PASSWORD_RESET",
  "HEALTH_DEEP_CHECKED",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Actions that are always about one version, so their row must carry `version_id`
 * (NF-OP-10, AC-HIST-01.3). A row of any other action is about a version too when it names
 * a run, a decision, a release or a file hash (see `isAboutVersion`).
 */
export const VERSION_ACTIONS: ReadonlySet<string> = new Set<AuditAction>([
  "VERSION_UPLOADED",
  "SUBMISSION_UPDATED",
  "RECORD_EDITED",
  "CLAIM_ADDED",
  "CLAIM_UPDATED",
  "CLAIM_REMOVED",
  "VERSION_SUBMITTED",
  "VERSION_DISCARDED",
  "DRAFT_DISCARDED",
  "FILE_DOWNLOADED",
  "APPROVAL_SUPERSEDED",
  "RUN_CREATED",
  "RUN_REUSED",
  "RUN_SUCCEEDED",
  "RUN_FAILED",
  "RUN_NA",
  "VERSION_SCORED",
  "SCORING_FAILED",
  "VERSION_SCORING_FAILED",
  "SCORING_RETRIED",
  "VERSION_APPROVED",
  "VERSION_REJECTED",
  "CHECK_OVERRIDDEN",
  "VERSION_ESCALATED",
  "ESCALATION_RESOLVED",
  "NA_CONFIRMED",
  "ADMIN_REJECTED_APPROVED",
  "VERSION_RELEASED",
  "RELEASE_BLOCKED",
  "RELEASE_EXPORTED",
]);

/**
 * Format of an action name. A refused attempt may use the name of the guarded operation
 * (for example `DECISION_APPROVE`, `ACTIVITY_VIEW`), so names outside AUDIT_ACTIONS are allowed
 * as long as they have this shape.
 */
export const ACTION_NAME = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
export const ACTION_NAME_MAX = 64;

/** Id columns a history row can carry (Data.md §3.5). */
export const AUDIT_ID_FIELDS = ["campaignId", "assetId", "versionId", "fileSha256", "runId", "packRef", "decisionId", "releaseId"] as const;
export type AuditIdField = (typeof AUDIT_ID_FIELDS)[number];

const CAMPAIGN = ["campaignId"] as const;
const VERSION = ["campaignId", "assetId", "versionId"] as const;

/**
 * The ids a successful action must carry (FR-HIST-01 "Each row … campaign, asset, version, file hash,
 * run, pack, decision, release"). A denied or blocked attempt carries what was known when it was
 * refused, so this applies to `ok` rows only. Actions not listed need no id.
 */
export const REQUIRED_IDS: Readonly<Partial<Record<AuditAction, readonly AuditIdField[]>>> = {
  MEMBER_INVITED: CAMPAIGN,
  INVITATION_CREATED: CAMPAIGN,
  INVITATION_ACCEPTED: CAMPAIGN,
  MEMBER_ROLES_CHANGED: CAMPAIGN,
  CAMPAIGN_CREATED: CAMPAIGN,
  CAMPAIGN_UPDATED: CAMPAIGN,
  CAMPAIGN_STATUS_CHANGED: CAMPAIGN,
  PACK_MAPPED: [...CAMPAIGN, "packRef"],
  MARK_ADDED: CAMPAIGN,
  MARK_ENDED: CAMPAIGN,
  ASSET_CREATED: ["campaignId", "assetId"],
  VERSION_UPLOADED: [...VERSION, "fileSha256"],
  SUBMISSION_UPDATED: VERSION,
  RECORD_EDITED: VERSION,
  CLAIM_ADDED: VERSION,
  CLAIM_UPDATED: VERSION,
  CLAIM_REMOVED: VERSION,
  VERSION_SUBMITTED: VERSION,
  VERSION_DISCARDED: VERSION,
  DRAFT_DISCARDED: VERSION,
  FILE_DOWNLOADED: VERSION,
  APPROVAL_SUPERSEDED: VERSION,
  RUN_CREATED: [...VERSION, "runId"],
  RUN_REUSED: [...VERSION, "runId"],
  RUN_SUCCEEDED: [...VERSION, "runId"],
  RUN_FAILED: [...VERSION, "runId"],
  RUN_NA: [...VERSION, "runId"],
  VERSION_SCORED: VERSION,
  SCORING_FAILED: VERSION,
  VERSION_SCORING_FAILED: VERSION,
  SCORING_RETRIED: VERSION,
  VERSION_APPROVED: [...VERSION, "decisionId"],
  VERSION_REJECTED: [...VERSION, "decisionId"],
  CHECK_OVERRIDDEN: [...VERSION, "decisionId"],
  VERSION_ESCALATED: [...VERSION, "decisionId"],
  ESCALATION_RESOLVED: [...VERSION, "decisionId"],
  NA_CONFIRMED: [...VERSION, "decisionId"],
  ADMIN_REJECTED_APPROVED: [...VERSION, "decisionId"],
  VERSION_RELEASED: [...VERSION, "fileSha256", "releaseId"],
  RELEASE_BLOCKED: VERSION,
  RELEASE_EXPORTED: [...VERSION, "releaseId"],
  PACK_PUBLISHED: ["packRef"],
  PACK_REVOKED: ["packRef"],
};
