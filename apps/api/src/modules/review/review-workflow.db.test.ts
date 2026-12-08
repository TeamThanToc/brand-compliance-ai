import { createDb, schema, uuidv7 } from "@bcai/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Session } from "../../env.js";
import { commitReviewDecision, type DecisionContext } from "./decision-repository.js";
import type { ReviewTransaction } from "./review-db.js";

const { asset, assetVersion, auditEvent, campaign, campaignMember, checkRun, checkResult, decision, finding, notification, user } = schema;
const node = globalThis as { process?: { env: Record<string, string | undefined> } };
const databaseUrl = node.process?.env.REVIEW_TEST_DATABASE_URL;
const now = new Date();
const scoredAt = new Date(now.getTime() - 3_600_000).toISOString();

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
  await tx.insert(user).values([maker, checker, admin].map((id, index) => ({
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

  function submit(input: DecisionContext["input"], actorId = checker, overrides: Partial<DecisionContext> = {}) {
    return commitReviewDecision(tx, {
      versionId, session: member(actorId), input, key: `idem_${uuidv7()}`, requestId: "review-test", now, ...overrides,
    });
  }
  return { submit, maker, checker, admin, versionId, manualId };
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

  it("AC-REVIEW-03.4 refuses a Maker/Checker's own approval and retains the denied history row", () => withRollback(async (tx) => {
    const s = await setup(tx);
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" }, s.maker)).rejects.toMatchObject({ code: "SEPARATION_OF_DUTIES" });
    const rows = await tx.select().from(auditEvent).where(eq(auditEvent.versionId, s.versionId));
    expect(rows).toMatchObject([{ actorId: s.maker, outcome: "denied", reason: expect.stringContaining("SEPARATION_OF_DUTIES") }]);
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
    await tx.update(assetVersion).set({ status: "rejected" }).where(eq(assetVersion.id, s.versionId));
    await expect(s.submit({ kind: "approve", expectedStatus: "in_review" })).rejects.toMatchObject({ code: "STALE_VERSION" });
  }));
});
