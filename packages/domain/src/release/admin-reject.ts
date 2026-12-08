// Owner: M4 (Ownership.md). An Admin rejects an approved version instead of releasing it
// (FR-REL-07, ADR-038). Pure rule; apps/api/src/modules/release/admin-reject.ts applies it, and
// M3's decision route (submitDecision) hands it a `reject` on an approved version.
import type { Role, VersionStatus } from "@bcai/contracts";

/** Minimum length of the reason, after trimming (FR-REL-07). */
export const ADMIN_REJECT_MIN_REASON = 10;

/** Statuses that count as "in flight" for an asset (Data.md: one version in flight). A rejected version is not one. */
export const IN_FLIGHT_STATUSES: readonly VersionStatus[] = ["draft", "scoring", "in_review"];

/** True when a decision belongs to FR-REL-07 rather than to the Checker's review (FR-REVIEW-05). */
export const isAdminReject = (kind: string, currentStatus: VersionStatus): boolean => kind === "reject" && currentStatus === "approved";

export interface AdminRejectInput {
  version: { status: VersionStatus; preparedBy: string };
  actor: { userId: string; campaignRoles: readonly Role[] };
  /** The status the screen showed (FR-REVIEW-08). */
  expectedStatus: VersionStatus;
  comment: string | undefined | null;
}

export type AdminRejectCheck =
  | { ok: true; comment: string; nextStatus: "rejected"; actorRole: "admin" }
  | {
      ok: false;
      code: "FORBIDDEN" | "SEPARATION_OF_DUTIES" | "STALE_VERSION" | "INVALID_TRANSITION" | "VALIDATION_FAILED";
      message: string;
      /** A refused attempt at a guarded action is recorded (FR-HIST-01); a malformed or stale request is not. */
      recordAs: "denied" | null;
    };

/** Checks, in this order: role, separation of duties, stale screen, state, reason. */
export function checkAdminReject(i: AdminRejectInput): AdminRejectCheck {
  if (!i.actor.campaignRoles.includes("admin"))
    return { ok: false, code: "FORBIDDEN", message: "Only a campaign Admin can reject an approved version.", recordAs: "denied" };
  if (i.actor.userId === i.version.preparedBy)
    return { ok: false, code: "SEPARATION_OF_DUTIES", message: "You prepared this version, so you cannot reject it.", recordAs: "denied" };
  if (i.version.status !== i.expectedStatus)
    return { ok: false, code: "STALE_VERSION", message: "The version changed; reload and try again.", recordAs: null };
  if (i.version.status !== "approved")
    return { ok: false, code: "INVALID_TRANSITION", message: "Only an approved version can be rejected by an Admin.", recordAs: null };
  const comment = i.comment?.trim() ?? "";
  if (comment.length < ADMIN_REJECT_MIN_REASON)
    return { ok: false, code: "VALIDATION_FAILED", message: `Write a reason of at least ${ADMIN_REJECT_MIN_REASON} characters.`, recordAs: null };
  return { ok: true, comment, nextStatus: "rejected", actorRole: "admin" };
}
