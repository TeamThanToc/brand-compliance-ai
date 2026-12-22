import { schema, uuidv7, type Db } from "@bcai/db";
import type { ActorRole, ApiErrorCode, AuditOutcome, Decision, NotificationKind, Role } from "@bcai/contracts";
import { and, desc, eq, sql } from "drizzle-orm";
import { planDecision, type DecisionInput, type ReviewCheck, type ReviewFacts } from "../../../../../packages/domain/src/review/decisions.js";
import type { Bindings, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { adminRejectApproved, drizzleAdminRejectStore, isAdminReject } from "../release/admin-reject.js";
import { enqueueNotificationEmails, notifyInTx } from "../notifications/worker.js";
import { getEvidenceBucket, type DecisionEvidence, type EvidenceBucket } from "./decision-request.js";
import { versionMeasurements } from "./measurements.js";
import { toIsoUtc, withReviewDb, type ReviewTransaction } from "./review-db.js";

const { asset, assetVersion, auditEvent, campaignMember, checkResult, checkRun, decision, finding, rule } = schema;

const ACTION: Record<Decision["kind"], string> = {
  approve: "VERSION_APPROVED",
  reject: "VERSION_REJECTED",
  override: "CHECK_OVERRIDDEN",
  escalate: "VERSION_ESCALATED",
  resolve_escalation: "ESCALATION_RESOLVED",
  confirm_na: "NA_CONFIRMED",
};

type Subject = Pick<typeof assetVersion.$inferSelect, "id" | "assetId" | "status" | "escalated" | "preparedBy" | "sha256" | "channel" | "intent"> & {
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
  evidence?: DecisionEvidence;
  requestId: string;
  now: Date;
  appOrigin?: string;
};

function measuredOf(row: DecisionRow): string[] {
  const codes = (row.detail as { confirmedRuleCodes?: unknown } | null)?.confirmedRuleCodes;
  return Array.isArray(codes) ? codes.filter((code): code is string => typeof code === "string") : [];
}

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
    channel: assetVersion.channel,
    intent: assetVersion.intent,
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
    kind: finding.kind,
    severity: finding.severity,
    verified: finding.quoteVerified,
    overridable: rule.overridable,
  }).from(latestRuns)
    .leftJoin(checkResult, eq(checkResult.runId, latestRuns.id))
    .leftJoin(finding, eq(finding.resultId, checkResult.id))
    .leftJoin(rule, eq(rule.id, finding.ruleId));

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
      checks[row.type] = check = { band, manualIds: [], locked: false };
    }
    if (row.status !== "succeeded") continue;
    if (row.kind === "manual_check" && row.findingId) check.manualIds.push(row.findingId);
    if (row.verified && row.overridable === false && (row.severity === "blocking" || row.severity === "major")) {
      check.locked = true;
    }
  }
  const measurements = (await versionMeasurements(tx, subject.id, subject.channel, subject.intent)).map((m) => m.code);
  return { status: subject.status, escalated: subject.escalated, checks, decisions, measurements };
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
    detail: saved ? {
      displayId: saved.displayId, checkType: saved.checkType, fromBand: saved.fromBand, toBand: saved.toBand,
      ...(measuredOf(saved).length ? { confirmedRuleCodes: measuredOf(saved) } : {}),
    } : {},
    requestId: context.requestId,
    at: saved?.createdAt ?? context.now.toISOString(),
  });
}

async function queueNotifications(tx: ReviewTransaction, subject: Subject, saved: DecisionRow, latestEscalation: DecisionRow | undefined, appOrigin: string): Promise<string[]> {
  const eventId = `decision:${saved.id}`;
  const message = saved.comment ? `${subject.displayRef}: ${saved.comment}` : `${subject.displayRef} · ${saved.displayId}`;
  switch (saved.kind) {
    case "approve":
      return notifyInTx(tx, appOrigin, { eventId, kind: "version_approved", versionId: subject.id, actorId: saved.actorId, title: "Version approved", message });
    case "reject":
      return notifyInTx(tx, appOrigin, { eventId, kind: "version_rejected", versionId: subject.id, actorId: saved.actorId, title: "Version rejected", message, comment: saved.comment ?? "" });
    case "escalate":
      return notifyInTx(tx, appOrigin, { eventId, kind: "version_escalated", versionId: subject.id, actorId: saved.actorId, title: "Version escalated", message });
    case "resolve_escalation":
      if (!latestEscalation) return [];
      return notifyInTx(tx, appOrigin, { eventId, kind: "escalation_resolved", versionId: subject.id, actorId: saved.actorId, title: "Escalation resolved", message, escalatingChecker: latestEscalation.actorId });
    default:
      return [];
  }
}

export async function commitReviewDecision(
  db: Pick<Db, "select" | "transaction">,
  context: DecisionContext,
  resolveBucket: () => EvidenceBucket,
  outEmailIds?: string[],
) {
  const { input, session, key, evidence } = context;
  let uploaded: { bucket: EvidenceBucket; key: string } | undefined;
  try {
    const outcome = await db.transaction<DecisionOutcome>(async (tx) => {
      const subject = await readLockedVersion(tx, context.versionId);
      const memberships = await tx.select({ role: campaignMember.role }).from(campaignMember)
        .where(and(eq(campaignMember.campaignId, subject.campaignId), eq(campaignMember.userId, session.userId)));
      const roles = memberships.map(({ role }) => role);
      if (roles.length === 0 && session.orgRole !== "org_admin") throw new ApiFailure("NOT_FOUND");
      // Campaign Admin resolution is separate from M4's rejection of an approved version.
      const actorRole: ActorRole = input.kind === "resolve_escalation" ? "admin" : "checker";
      const refuse = async (code: ApiErrorCode, message?: string): Promise<DecisionOutcome> => {
        const failure = new ApiFailure(code, message);
        const denied = code === "FORBIDDEN" || code === "SEPARATION_OF_DUTIES";
        await recordReviewEvent(tx, subject, context, roles, denied ? "denied" : "blocked", failure.code + ": " + failure.message);
        return { ok: false, failure };
      };
      if (!roles.includes(actorRole)) return refuse("FORBIDDEN");
      if (subject.preparedBy === session.userId) return refuse("SEPARATION_OF_DUTIES", "You prepared this version.");

      const [prior] = await tx.select().from(decision).where(eq(decision.idempotencyKey, key));
      if (prior) return { ok: true, decision: replay(prior, context) };
      if (subject.status !== input.expectedStatus) return refuse("STALE_VERSION");

      const earlier = await tx.select().from(decision)
        .where(eq(decision.versionId, subject.id)).orderBy(desc(decision.createdAt), desc(decision.id));
      const facts = await readReviewFacts(tx, subject, earlier);
      const plan = planDecision(facts, input, Boolean(evidence));
      if ("error" in plan) return refuse(plan.error, plan.message);

      const decisionId = uuidv7();
      const storageKey = evidence ? `evidence/${decisionId}/${crypto.randomUUID()}` : null;
      const displayId = input.kind === "approve"
        ? sql<string>`'APR-' || nextval('approval_display_seq')::text`
        : sql<string>`'DEC-' || nextval('decision_display_seq')::text`;
      const [saved] = await tx.insert(decision).values({
        id: decisionId,
        displayId,
        versionId: subject.id,
        kind: input.kind,
        actorRole,
        checkType: plan.checkType ?? null,
        fromBand: plan.fromBand ?? null,
        toBand: plan.toBand ?? null,
        comment: plan.comment,
        detail: plan.manualIds ? { tickedManualFindingIds: plan.manualIds, ...(plan.confirmedRuleCodes ? { confirmedRuleCodes: plan.confirmedRuleCodes } : {}) } : {},
        evidenceFileName: evidence?.file.name ?? null,
        evidenceR2Key: storageKey,
        actorId: session.userId,
        idempotencyKey: key,
        createdAt: sql`clock_timestamp()`,
      }).onConflictDoNothing({ target: decision.idempotencyKey }).returning();
      if (!saved) {
        const [collision] = await tx.select().from(decision).where(eq(decision.idempotencyKey, key));
        if (!collision) throw new Error("Decision conflict without a stored outcome");
        return { ok: true, decision: replay(collision, context) };
      }

      if (plan.status || plan.escalated !== undefined) {
        await tx.update(assetVersion).set({
          ...(plan.status ? { status: plan.status, statusChangedAt: saved.createdAt } : {}),
          escalated: plan.escalated,
        }).where(eq(assetVersion.id, subject.id));
      }
      await recordReviewEvent(tx, subject, context, roles, "ok", saved.comment, saved);
      const emailIds = await queueNotifications(tx, subject, saved, earlier.find((item) => item.kind === "escalate"), context.appOrigin ?? "https://app.local");
      outEmailIds?.push(...emailIds);

      if (evidence && storageKey) {
        const bucket = resolveBucket();
        uploaded = { bucket, key: storageKey };
        const putOptions: { sha256?: string; httpMetadata: { contentType: string } } = evidence.sha256
          ? { sha256: evidence.sha256, httpMetadata: { contentType: evidence.contentType } }
          : { httpMetadata: { contentType: evidence.contentType } };
        await bucket.put(storageKey, await evidence.file.arrayBuffer(), putOptions);
      }
      return { ok: true, decision: responseOf(saved) };
    });
    if (!outcome.ok) throw outcome.failure;
    return outcome.decision;
  } catch (error) {
    // On an ambiguous commit, preserve evidence unless the database confirms there is no reference.
    if (uploaded) {
      try {
        const [saved] = await db.select({ id: decision.id }).from(decision)
          .where(eq(decision.evidenceR2Key, uploaded.key)).limit(1);
        if (!saved) await uploaded.bucket.delete(uploaded.key);
      } catch {
        // Keep the original database or storage error.
      }
    }
    throw error;
  }
}

export const submitReviewDecision = async (env: Bindings, context: DecisionContext) => {
  const emailIds: string[] = [];
  const decision = await withReviewDb(env, (db) => {
    if (isAdminReject(context.input.kind, context.input.expectedStatus)) {
      return adminRejectApproved({
        store: drizzleAdminRejectStore(db),
        actor: context.session,
        requestId: context.requestId,
        versionId: context.versionId,
        input: {
          expectedStatus: context.input.expectedStatus,
          comment: context.input.comment,
          idempotencyKey: context.key,
        },
        now: context.now,
        appOrigin: context.appOrigin,
        onEmailIds: (ids) => {
          emailIds.push(...ids);
        },
      });
    }
    return commitReviewDecision(db, context, () => getEvidenceBucket(env), emailIds);
  });
  await enqueueNotificationEmails(env, emailIds);
  return decision;
};
