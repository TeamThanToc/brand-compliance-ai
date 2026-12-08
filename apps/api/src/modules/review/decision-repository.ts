import { schema, uuidv7, type Db } from "@bcai/db";
import type { ApiErrorCode, AuditOutcome, Decision, Role } from "@bcai/contracts";
import { and, desc, eq, sql } from "drizzle-orm";
import { planDecision, type DecisionInput, type ReviewCheck, type ReviewFacts } from "../../../../../packages/domain/src/review/decisions.js";
import type { Bindings, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { toIsoUtc, withReviewDb, type ReviewTransaction } from "./review-db.js";

const { asset, assetVersion, auditEvent, campaignMember, checkResult, checkRun, decision, finding, notification } = schema;

const ACTION: Record<DecisionInput["kind"], string> = {
  approve: "VERSION_APPROVED",
  confirm_na: "NA_CONFIRMED",
};

type Subject = Pick<typeof assetVersion.$inferSelect, "id" | "assetId" | "status" | "escalated" | "preparedBy" | "sha256"> & {
  campaignId: string;
  displayRef: string;
};
type DecisionRow = typeof decision.$inferSelect;
type DecisionOutcome = { ok: true; decision: Decision } | { ok: false; failure: ApiFailure };

export type DecisionContext = {
  versionId: string;
  session: Session;
  input: DecisionInput;
  key: string;
  requestId: string;
  now: Date;
};

function responseOf(row: DecisionRow): Decision {
  const { detail, evidenceR2Key: _evidence, ...rest } = row;
  const ticks = (detail as { tickedManualFindingIds?: unknown } | null)?.tickedManualFindingIds;
  return {
    ...rest,
    createdAt: toIsoUtc(row.createdAt),
    tickedManualFindingIds: Array.isArray(ticks) ? ticks.filter((id): id is string => typeof id === "string") : [],
  };
}

function replay(row: DecisionRow, context: DecisionContext) {
  if (row.versionId !== context.versionId || row.actorId !== context.session.userId || row.kind !== context.input.kind) {
    throw new ApiFailure("VALIDATION_FAILED", "That Idempotency-Key was used for another decision.");
  }
  return responseOf(row);
}

async function readLockedVersion(tx: ReviewTransaction, versionId: string): Promise<Subject> {
  const [row] = await tx.select({
    id: assetVersion.id,
    assetId: assetVersion.assetId,
    status: assetVersion.status,
    escalated: assetVersion.escalated,
    preparedBy: assetVersion.preparedBy,
    sha256: assetVersion.sha256,
    versionNo: assetVersion.versionNo,
    assetRef: asset.displayId,
    campaignId: asset.campaignId,
  }).from(assetVersion)
    .innerJoin(asset, eq(asset.id, assetVersion.assetId))
    .where(eq(assetVersion.id, versionId))
    .for("update", { of: assetVersion });
  if (!row) throw new ApiFailure("NOT_FOUND");
  return { ...row, displayRef: `${row.assetRef} v${row.versionNo}` };
}

async function readReviewFacts(tx: ReviewTransaction, subject: Subject, decisions: DecisionRow[]): Promise<ReviewFacts> {
  const latestRuns = tx.selectDistinctOn([checkRun.checkType], {
    id: checkRun.id,
    checkType: checkRun.checkType,
    status: checkRun.status,
  }).from(checkRun).where(eq(checkRun.versionId, subject.id))
    .orderBy(checkRun.checkType, desc(checkRun.round))
    .as("review_latest_runs");

  const rows = await tx.select({
    type: latestRuns.checkType,
    status: latestRuns.status,
    rawBand: checkResult.band,
    scoredAt: checkResult.createdAt,
    findingId: finding.id,
  }).from(latestRuns)
    .leftJoin(checkResult, eq(checkResult.runId, latestRuns.id))
    .leftJoin(finding, and(eq(finding.resultId, checkResult.id), eq(finding.kind, "manual_check")));

  const checks: ReviewFacts["checks"] = {};
  for (const row of rows) {
    let check = checks[row.type];
    if (!check) {
      let band: ReviewCheck["band"] = null;
      if (row.status === "na") band = "na";
      if (row.status === "succeeded" && row.rawBand && row.scoredAt) {
        const scoredAt = Date.parse(row.scoredAt);
        const override = decisions.find((d) =>
          d.kind === "override" && d.checkType === row.type && Date.parse(d.createdAt) >= scoredAt);
        band = override?.toBand ?? row.rawBand;
      }
      checks[row.type] = check = { band, manualIds: [] };
    }
    if (row.status !== "succeeded") continue;
    if (row.findingId) check.manualIds.push(row.findingId);
  }
  return { status: subject.status, escalated: subject.escalated, checks, decisions };
}

// Local adapters until the M4 history and M5 notification helpers land.
async function recordReviewEvent(tx: ReviewTransaction, subject: Subject, context: DecisionContext, roles: Role[], outcome: AuditOutcome, reason: string | null, saved?: DecisionRow) {
  await tx.insert(auditEvent).values({
    actorId: context.session.userId,
    actorRoles: roles,
    action: ACTION[context.input.kind],
    outcome,
    reason,
    campaignId: subject.campaignId,
    assetId: subject.assetId,
    versionId: subject.id,
    fileSha256: subject.sha256,
    decisionId: saved?.id,
    detail: saved ? { displayId: saved.displayId, checkType: saved.checkType, fromBand: saved.fromBand, toBand: saved.toBand } : {},
    requestId: context.requestId,
    at: saved?.createdAt ?? context.now.toISOString(),
  });
}

async function queueApprovalNotifications(tx: ReviewTransaction, subject: Subject, saved: DecisionRow) {
  if (saved.kind !== "approve") return;
  const admins = await tx.select({ userId: campaignMember.userId }).from(campaignMember)
    .where(and(eq(campaignMember.campaignId, subject.campaignId), eq(campaignMember.role, "admin")));
  const recipients = admins.filter(({ userId }) => userId !== saved.actorId);
  if (recipients.length === 0) return;

  await tx.insert(notification).values(recipients.map(({ userId }) => ({
    userId,
    kind: "version_approved" as const,
    payload: {
      title: "Version approved",
      message: saved.comment ? `${subject.displayRef}: ${saved.comment}` : `${subject.displayRef} · ${saved.displayId}`,
      targetUrl: `/campaigns/${subject.campaignId}/assets/${subject.assetId}/versions/${subject.id}`,
      versionId: subject.id,
    },
  })));
}

export async function commitReviewDecision(db: Pick<Db, "transaction">, context: DecisionContext) {
  const { input, session, key } = context;
  const outcome = await db.transaction<DecisionOutcome>(async (tx) => {
    const subject = await readLockedVersion(tx, context.versionId);
    const memberships = await tx.select({ role: campaignMember.role }).from(campaignMember)
      .where(and(eq(campaignMember.campaignId, subject.campaignId), eq(campaignMember.userId, session.userId)));
    const roles = memberships.map(({ role }) => role);
    const refuse = async (code: ApiErrorCode, message?: string): Promise<DecisionOutcome> => {
      const failure = new ApiFailure(code, message);
      const denied = code === "FORBIDDEN" || code === "SEPARATION_OF_DUTIES";
      await recordReviewEvent(tx, subject, context, roles, denied ? "denied" : "blocked", failure.code + ": " + failure.message);
      return { ok: false, failure };
    };
    if (!roles.includes("checker")) return refuse("FORBIDDEN");
    if (subject.preparedBy === session.userId) return refuse("SEPARATION_OF_DUTIES", "You prepared this version.");

    const [prior] = await tx.select().from(decision).where(eq(decision.idempotencyKey, key));
    if (prior) return { ok: true, decision: replay(prior, context) };
    if (subject.status !== input.expectedStatus) return refuse("STALE_VERSION");

    const earlier = await tx.select().from(decision)
      .where(eq(decision.versionId, subject.id)).orderBy(desc(decision.createdAt), desc(decision.id));
    const facts = await readReviewFacts(tx, subject, earlier);
    const plan = planDecision(facts, input);
    if ("error" in plan) return refuse(plan.error, plan.message);

    const decisionId = uuidv7();
    const displayId = input.kind === "approve"
      ? sql<string>`'APR-' || nextval('approval_display_seq')::text`
      : sql<string>`'DEC-' || nextval('decision_display_seq')::text`;
    const [saved] = await tx.insert(decision).values({
      id: decisionId,
      displayId,
      versionId: subject.id,
      kind: input.kind,
      actorRole: "checker",
      checkType: plan.checkType ?? null,
      fromBand: plan.fromBand ?? null,
      toBand: plan.toBand ?? null,
      comment: plan.comment,
      detail: plan.manualIds ? { tickedManualFindingIds: plan.manualIds } : {},
      actorId: session.userId,
      idempotencyKey: key,
      createdAt: sql`clock_timestamp()`,
    }).onConflictDoNothing({ target: decision.idempotencyKey }).returning();
    if (!saved) {
      const [collision] = await tx.select().from(decision).where(eq(decision.idempotencyKey, key));
      if (!collision) throw new Error("Decision conflict without a stored outcome");
      return { ok: true, decision: replay(collision, context) };
    }

    if (plan.status) {
      await tx.update(assetVersion).set({ status: plan.status, statusChangedAt: saved.createdAt })
        .where(eq(assetVersion.id, subject.id));
    }
    await recordReviewEvent(tx, subject, context, roles, "ok", saved.comment, saved);
    await queueApprovalNotifications(tx, subject, saved);
    return { ok: true, decision: responseOf(saved) };
  });
  if (!outcome.ok) throw outcome.failure;
  return outcome.decision;
}

export const submitReviewDecision = (env: Bindings, context: DecisionContext) =>
  withReviewDb(env, (db) => commitReviewDecision(db, context));
