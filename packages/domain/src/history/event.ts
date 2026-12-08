// Owner: M4 (Ownership.md). Pure rules for one history row (FR-HIST-01, Data.md §3.5).
// No I/O: apps/api/src/modules/history/record.ts writes the row this builds, in the action's transaction.
import { AuditOutcomeSchema, Sha256Schema, type AuditOutcome, type Role } from "@bcai/contracts";
import { ACTION_NAME, ACTION_NAME_MAX, REQUIRED_IDS, VERSION_ACTIONS, type AuditAction } from "./actions.js";

/** A campaign role, the org admin role, or the scoring worker (same values as AuditEvent.actorRoles). */
export type AuditActorRole = Role | "org_admin" | "system";

/** Who acted. `userId` is null only for the system (scoring worker, sweeps). */
export interface AuditActor {
  userId: string | null;
  /** Roles the actor held for this action (campaign roles plus org_admin), at the time of the action. */
  roles: readonly AuditActorRole[];
}

export const SYSTEM_ACTOR: AuditActor = Object.freeze({ userId: null, roles: Object.freeze(["system"] as const) });

/** Request-wide part of every row. */
export interface AuditContext {
  actor: AuditActor;
  requestId: string;
}

/** What a module says happened. Ids are plain values; the log never depends on foreign keys. */
export interface AuditEventInput {
  /** One of AUDIT_ACTIONS; a refused attempt may name the guarded operation instead (see ACTION_NAME). */
  action: AuditAction | (string & {});
  /** Default `ok`. `denied` and `blocked` need a reason. */
  outcome?: AuditOutcome;
  reason?: string | null;
  campaignId?: string | null;
  assetId?: string | null;
  versionId?: string | null;
  fileSha256?: string | null;
  runId?: string | null;
  /** Rule pack and version, e.g. `NF-PACK-SG-DIGITAL@1.0.0`. */
  packRef?: string | null;
  decisionId?: string | null;
  releaseId?: string | null;
  /** Extra facts: error codes, scores, gate names. Never file contents, claim text or prompts. */
  detail?: Record<string, unknown>;
}

/** Column values of one `audit_event` row, except the ones the database fills (`id`, `at`). */
export interface AuditRow {
  actorId: string | null;
  actorRoles: AuditActorRole[];
  action: string;
  outcome: AuditOutcome;
  reason: string | null;
  campaignId: string | null;
  assetId: string | null;
  versionId: string | null;
  fileSha256: string | null;
  runId: string | null;
  packRef: string | null;
  decisionId: string | null;
  releaseId: string | null;
  detail: Record<string, unknown>;
  requestId: string;
}

/** A history row that breaks a rule. It is a programming error: the action's transaction must fail with it. */
export class AuditEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuditEventError";
  }
}

/** True when the row is about one version, so it must carry `version_id` (NF-OP-10). */
export function isAboutVersion(input: AuditEventInput): boolean {
  return (
    VERSION_ACTIONS.has(input.action) ||
    Boolean(input.runId || input.decisionId || input.releaseId || input.fileSha256)
  );
}

const blank = (v: string | null | undefined) => v === undefined || v === null || v.trim() === "";
const orNull = (v: string | null | undefined) => (blank(v) ? null : v!);

/**
 * Checks one event and returns the row to insert.
 * @throws AuditEventError when the event breaks a rule of FR-HIST-01.
 */
export function buildAuditRow(ctx: AuditContext, input: AuditEventInput): AuditRow {
  const { action } = input;
  if (typeof action !== "string" || action.length > ACTION_NAME_MAX || !ACTION_NAME.test(action))
    throw new AuditEventError(`History action "${String(action)}" is not an UPPER_SNAKE name of at most ${ACTION_NAME_MAX} characters.`);

  const outcome = input.outcome ?? "ok";
  if (!AuditOutcomeSchema.safeParse(outcome).success) throw new AuditEventError(`History outcome "${outcome}" is not ok, denied or blocked.`);
  if (outcome !== "ok" && blank(input.reason)) throw new AuditEventError(`A ${outcome} attempt (${action}) needs a reason.`);

  if (blank(ctx.requestId)) throw new AuditEventError(`History row ${action} has no request id.`);
  // No roles is allowed: a person outside the campaign who is refused holds none.
  if (ctx.actor.userId === null && !ctx.actor.roles.includes("system"))
    throw new AuditEventError(`History row ${action} has no actor; use SYSTEM_ACTOR for the worker.`);

  if (isAboutVersion(input) && blank(input.versionId))
    throw new AuditEventError(`History row ${action} is about a version and must carry its version id (NF-OP-10).`);

  if (outcome === "ok") {
    const missing = (REQUIRED_IDS[action as AuditAction] ?? []).filter((f) => blank(input[f]));
    if (missing.length) throw new AuditEventError(`History row ${action} must carry ${missing.join(", ")} (FR-HIST-01).`);
  }

  if (!blank(input.fileSha256) && !Sha256Schema.safeParse(input.fileSha256).success)
    throw new AuditEventError(`History row ${action} has a file hash that is not a lowercase SHA-256.`);

  const detail = input.detail ?? {};
  if (typeof detail !== "object" || detail === null || Array.isArray(detail))
    throw new AuditEventError(`History row ${action} has a detail that is not an object.`);

  return {
    actorId: ctx.actor.userId,
    actorRoles: [...new Set(ctx.actor.roles)],
    action,
    outcome,
    reason: orNull(input.reason),
    campaignId: orNull(input.campaignId),
    assetId: orNull(input.assetId),
    versionId: orNull(input.versionId),
    fileSha256: orNull(input.fileSha256),
    runId: orNull(input.runId),
    packRef: orNull(input.packRef),
    decisionId: orNull(input.decisionId),
    releaseId: orNull(input.releaseId),
    detail,
    requestId: ctx.requestId,
  };
}
