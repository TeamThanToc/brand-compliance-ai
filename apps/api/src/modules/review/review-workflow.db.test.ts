import { createDb, schema, uuidv7 } from "@bcai/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import type { Session } from "../../env.js";
import { queryOverrideRate } from "./analytics.js";
import { commitReviewDecision, type DecisionContext } from "./decision-repository.js";
import { queryEscalations } from "./escalations.js";
import type { ReviewTransaction } from "./review-db.js";

const { asset, assetVersion, auditEvent, campaign, campaignMember, checkRun, checkResult, decision, finding, notification, user } = schema;
const node = globalThis as { process?: { env: Record<string, string | undefined> } };
const databaseUrl = node.process?.env.REVIEW_TEST_DATABASE_URL;
const now = new Date();
const scoredAt = new Date(now.getTime() - 3_600_000).toISOString();
const comment = "Please correct the area highlighted by the checker.";

function member(userId: string): Session {
  return { userId, orgRole: "member" };
}

async function withRollback(run: (tx: ReviewTransaction) => Promise<void>) {
  if (!databaseUrl) throw new Error("Set REVIEW_TEST_DATABASE_URL to a disposable database with the migrations applied.");
  const { db, close } = createDb(databaseUrl);
  const rollback = Symbol("rollback review fixture");
  try {
    await db.transaction(async (tx) => {
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await close();
  }
}

async function setup(tx: ReviewTransaction, options: { logoFail?: boolean; masNa?: boolean; manual?: boolean } = {}) {
  const maker = uuidv7();
  const checker = uuidv7();
  const admin = uuidv7();
  const reviewerMaker = uuidv7();
  await tx.insert(user).values([maker, checker, admin, reviewerMaker].map((id, index) => ({
    id,
    name: `Review fixture ${index}`,
    displayName: `Review fixture ${index}`,
    email: `${id}@example.com`,
  })));
  const campaignId = uuidv7();
  await tx.insert(campaign).values({
    id: campaignId, name: "Review fixture campaign", ownerId: admin, createdBy: admin, endsAt: "2026-12-31T12:00:00Z",
  });
  await tx.insert(campaignMember).values([
    { campaignId, userId: maker, role: "maker", grantedBy: admin },
    { campaignId, userId: maker, role: "checker", grantedBy: admin },
    { campaignId, userId: checker, role: "checker", grantedBy: admin },
    { campaignId, userId: admin, role: "admin", grantedBy: admin },
    { campaignId, userId: reviewerMaker, role: "maker", grantedBy: admin },
  ]);
  const assetId = uuidv7();
  await tx.insert(asset).values({ id: assetId, campaignId, name: "Review fixture artwork", createdBy: maker, versionCounter: 1 });
  const versionId = uuidv7();
  await tx.insert(assetVersion).values({
    id: versionId, assetId, versionNo: 1, status: "in_review", r2Key: `fixtures/${versionId}`,
    sha256: "a".repeat(64), originalName: "creative.pdf", mime: "application/pdf", sizeBytes: 128,
    pageCount: 1, preparedBy: maker, channel: "social", statusChangedAt: scoredAt,
  });

  const resultIds = { logo: uuidv7(), brand: uuidv7(), mas: uuidv7() };
  for (const type of ["logo", "brand", "mas"] as const) {
    const id = uuidv7();
    const na = type === "mas" && options.masNa;
    await tx.insert(checkRun).values({
      id, versionId, checkType: type, status: na ? "na" : "succeeded",
      naReason: na ? "Brand identity only" : null, createdAt: scoredAt, settledAt: scoredAt,
    });
    if (na) continue;
    const score = type === "logo" && options.logoFail ? 24 : 83;
    await tx.insert(checkResult).values({
      id: resultIds[type], runId: id, versionId, checkType: type,
      modelScore: score, finalScore: score, band: score < 31 ? "fail" : "pass",
      reason: "Review fixture", uncertainty: "low", modelId: "fixture", promptVersion: "p2",
      schemaVersion: "1", rawRef: "fixture", createdAt: scoredAt,
    });
  }
  const manualId = uuidv7();
  if (options.manual) await tx.insert(finding).values({ id: manualId, resultId: resultIds.brand, kind: "manual_check" });

  const bucket = { put: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) };
  function submit(input: DecisionContext["input"], actorId = checker, overrides: Partial<DecisionContext> = {}) {
    return commitReviewDecision(tx, {
      versionId, session: member(actorId), input, key: `idem_${uuidv7()}`, requestId: "review-test", now, ...overrides,
    }, () => bucket);
  }
  return { submit, maker, checker, admin, reviewerMaker, versionId, manualId, resultIds, campaignId, bucket };
}

describe.skipIf(!databaseUrl)("review workflow on a disposable database", () => {
  it("AC-REVIEW-03.1 rejects a standing FAIL through the service and the database trigger", () => withRollback(async (tx) => {
    const s = await setup(tx, { logoFail: true });
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(tx.transaction((savepoint) => savepoint.insert(decision).values({
      displayId: `APR-${Date.now()}`, versionId: s.versionId, kind: "approve", actorRole: "checker",
      actorId: s.checker, idempotencyKey: `direct_${uuidv7()}`, detail: {},
    }))).rejects.toMatchObject({ cause: { code: "23514", message: expect.stringContaining("FAIL") } });
  }));

  it("AC-REVIEW-03.3 stores the APPROVAL and checklist with the status, history and Admin notification", () => withRollback(async (tx) => {
    const s = await setup(tx, { manual: true });
    const saved = await s.submit({ kind: "approve", expectedStatus: "in_review", tickedManualFindingIds: [s.manualId] });
    expect(saved).toMatchObject({ displayId: expect.stringMatching(/^APR-\d+$/), tickedManualFindingIds: [s.manualId] });
    expect(await tx.select({ status: assetVersion.status }).from(assetVersion).where(eq(assetVersion.id, s.versionId))).toEqual([{ status: "approved" }]);
    expect(await tx.select().from(auditEvent).where(eq(auditEvent.decisionId, saved.id))).toHaveLength(1);
    expect(await tx.select().from(notification).where(and(eq(notification.userId, s.admin), eq(notification.kind, "version_approved")))).toHaveLength(1);
  }));

  it("FR-REVIEW-04 refuses approval until the pack's needs-manual rules are confirmed, and records them (ADR-070)", () => withRollback(async (tx) => {
    const s = await setup(tx);
    const { guideline, rule, rulePack, packRule } = schema;
    const [guidelineId, ruleId, packId] = [uuidv7(), uuidv7(), uuidv7()];
    await tx.insert(guideline).values({
      id: guidelineId, code: `G-${guidelineId.slice(-8)}`, title: "Fixture guideline", versionLabel: "1.0", kind: "brand", language: "en",
      r2Key: "fixtures/g", sha256: "b".repeat(64), originalName: "g.pdf", pageTextsR2Key: "fixtures/g.json", pageCount: 1, createdBy: s.admin,
    });
    await tx.insert(rule).values({
      id: ruleId, guidelineId, code: "NF-LG-04", title: "Minimum size", standardText: "The logo is at least 160 px wide.", page: 1,
      checkType: "logo", severity: "major", needsManual: true, status: "approved", approvedBy: s.admin, approvedAt: scoredAt,
    });
    await tx.insert(rulePack).values({ id: packId, code: `NF-PACK-${packId.slice(-8)}`, version: "1.0.0", channels: ["social"], validFrom: scoredAt });
    await tx.insert(packRule).values({ packId, ruleId });
    await tx.update(checkRun).set({ packId }).where(eq(checkRun.versionId, s.versionId));

    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).rejects.toMatchObject({ code: "VALIDATION_FAILED", message: expect.stringContaining("NF-LG-04") });
    const saved = await s.submit({ kind: "approve", expectedStatus: "in_review", confirmedRuleCodes: ["NF-LG-04"] });
    const [event] = await tx.select().from(auditEvent).where(eq(auditEvent.decisionId, saved.id));
    expect(event?.detail).toMatchObject({ confirmedRuleCodes: ["NF-LG-04"] });
  }));

  it("AC-REVIEW-03.4 refuses a Maker/Checker's own approval and retains the denied history row", () => withRollback(async (tx) => {
    const s = await setup(tx);
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" }, s.maker)).rejects.toMatchObject({ code: "SEPARATION_OF_DUTIES" });
    const rows = await tx.select().from(auditEvent).where(eq(auditEvent.versionId, s.versionId));
    expect(rows).toMatchObject([{ actorId: s.maker, outcome: "denied", reason: expect.stringContaining("SEPARATION_OF_DUTIES") }]);
  }));

  it("AC-REVIEW-04.1 stores an override and its evidence while preserving the original scored band", () => withRollback(async (tx) => {
    const s = await setup(tx, { logoFail: true });
    const file = new File(["%PDF-1.7"], "authorization.pdf", { type: "application/pdf" });
    const saved = await s.submit({ kind: "override", expectedStatus: "in_review", checkType: "logo", toBand: "pass", comment }, s.checker, {
      evidence: { file, contentType: "application/pdf" },
    });
    expect(saved).toMatchObject({ fromBand: "fail", toBand: "pass", evidenceFileName: file.name });
    expect(s.bucket.put).toHaveBeenCalledOnce();
    expect(await tx.select({ band: checkResult.band }).from(checkResult).where(eq(checkResult.id, s.resultIds.logo))).toEqual([{ band: "fail" }]);
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).resolves.toMatchObject({ kind: "approve" });
  }));

  it("AC-REVIEW-06.1 keeps the version in review and makes the escalation visible to the campaign Admin", () => withRollback(async (tx) => {
    const s = await setup(tx);
    await s.submit({ kind: "escalate", expectedStatus: "in_review", comment });
    expect(await tx.select({ status: assetVersion.status, escalated: assetVersion.escalated }).from(assetVersion).where(eq(assetVersion.id, s.versionId)))
      .toEqual([{ status: "in_review", escalated: true }]);
    expect(await queryEscalations(tx, s.admin)).toMatchObject([{ versionId: s.versionId, comment, escalatedById: s.checker }]);
    expect(await queryEscalations(tx, s.checker)).toEqual([]);
    expect(await tx.select().from(notification).where(and(eq(notification.userId, s.admin), eq(notification.kind, "version_escalated"))))
      .toMatchObject([{ emailStatus: "pending" }]);
  }));

  it("AC-REVIEW-06.2 allows approval after an Admin resolves the escalation", () => withRollback(async (tx) => {
    const s = await setup(tx);
    await s.submit({ kind: "escalate", expectedStatus: "in_review", comment });
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await s.submit({ kind: "resolve_escalation", expectedStatus: "in_review", comment }, s.admin);
    expect(await queryEscalations(tx, s.admin)).toEqual([]);
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).resolves.toMatchObject({ kind: "approve" });
  }));

  it("AC-REVIEW-07.1 persists N/A confirmation before allowing approval", () => withRollback(async (tx) => {
    const s = await setup(tx, { masNa: true });
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(s.submit({ kind: "confirm_na", expectedStatus: "in_review", checkType: "mas" })).resolves.toMatchObject({
      kind: "confirm_na", checkType: "mas", fromBand: "na", toBand: "na",
    });
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).resolves.toMatchObject({ kind: "approve" });
  }));

  it("AC-REVIEW-08.1 replays the committed response without inserting another approval", () => withRollback(async (tx) => {
    const s = await setup(tx);
    const input = { kind: "approve", expectedStatus: "in_review" } as const;
    const key = `repeat_${uuidv7()}`;
    const first = await s.submit(input, s.checker, { key });
    expect(await s.submit(input, s.checker, { key })).toEqual(first);
    expect(await tx.select().from(decision).where(eq(decision.versionId, s.versionId))).toHaveLength(1);
  }));

  it("AC-REVIEW-08.2 refuses an approval submitted after a rejection", () => withRollback(async (tx) => {
    const s = await setup(tx);
    await s.submit({ kind: "reject", expectedStatus: "in_review", comment });
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).rejects.toMatchObject({ code: "STALE_VERSION" });
  }));

  it("AC-REVIEW-09.2 refuses analytics to Makers and Checkers without Admin access", () => withRollback(async (tx) => {
    const s = await setup(tx);
    for (const actor of [s.reviewerMaker, s.checker]) {
      await expect(queryOverrideRate(tx, member(actor), { campaignId: s.campaignId, days: 30 }, now))
        .rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(queryOverrideRate(tx, member(s.admin), { campaignId: s.campaignId, days: 30 }, now))
      .resolves.toEqual({ rows: [], topRules: [] });
  }));
});
