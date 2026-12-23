import { createDb, schema, uuidv7, type Db } from "@bcai/db";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { SYSTEM_ACTOR } from "../history/record.js";
import { createPgScoringStore } from "./store.js";

const node = globalThis as { process?: { env: Record<string, string | undefined> } };
const databaseUrl = node.process?.env.REVIEW_TEST_DATABASE_URL;
const at = new Date().toISOString();

async function withRollback(run: (tx: Db) => Promise<void>) {
  const { db, close } = createDb(databaseUrl!);
  const rollback = Symbol("rollback");
  try {
    await db.transaction(async (tx) => {
      await run(tx as unknown as Db);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await close();
  }
}

describe.skipIf(!databaseUrl)("measured rules on a disposable database", () => {
  it("FR-SCORE-05 stores FAIL for a model PASS when the Submit measurement breaks a pack rule (ADR-071)", () => withRollback(async (tx) => {
    const { user, campaign, asset, assetVersion, guideline, rule, rulePack, packRule, checkRun, checkResult, finding, auditEvent } = schema;
    const [maker, campaignId, assetId, versionId, guidelineId, ruleId, packId, runId] = Array.from({ length: 8 }, () => uuidv7());
    await tx.insert(user).values({ id: maker!, name: "Fixture", displayName: "Fixture", email: `${maker}@example.com` });
    await tx.insert(campaign).values({ id: campaignId!, name: "Measured fixture " + campaignId, ownerId: maker!, createdBy: maker!, endsAt: "2030-01-01T00:00:00Z" });
    await tx.insert(asset).values({ id: assetId!, campaignId: campaignId!, name: "Fixture", createdBy: maker!, versionCounter: 1 });
    await tx.insert(assetVersion).values({
      id: versionId!, assetId: assetId!, versionNo: 1, status: "scoring", r2Key: "fixtures/" + versionId, sha256: "a".repeat(64),
      originalName: "a.png", mime: "image/png", sizeBytes: 1, pageCount: 1, preparedBy: maker!, channel: "social", statusChangedAt: at,
    });
    await tx.insert(guideline).values({
      id: guidelineId!, code: "G-" + guidelineId!.slice(-8), title: "Fixture", versionLabel: "1.0", kind: "brand", language: "en",
      r2Key: "fixtures/g", sha256: "b".repeat(64), originalName: "g.pdf", pageTextsR2Key: "fixtures/g.json", pageCount: 1, createdBy: maker!,
    });
    await tx.insert(rule).values({
      id: ruleId!, guidelineId: guidelineId!, code: "NF-LG-04", title: "Minimum size", standardText: "At least 144 CSS px.", page: 1,
      checkType: "logo", severity: "major", needsManual: true, status: "approved", approvedBy: maker!, approvedAt: at,
    });
    await tx.insert(rulePack).values({ id: packId!, code: "NF-PACK-" + packId!.slice(-8), version: "1.0.0", channels: ["social"], validFrom: at });
    await tx.insert(packRule).values({ packId: packId!, ruleId: ruleId! });
    await tx.insert(checkRun).values({ id: runId!, versionId: versionId!, checkType: "logo", status: "running", packId: packId!, createdAt: at });
    await tx.insert(auditEvent).values({
      actorRoles: ["maker"], actorId: maker!, action: "VERSION_SUBMITTED", versionId: versionId!, campaignId: campaignId!, assetId: assetId!, requestId: "measured-test", outcome: "ok",
      detail: { measurements: [{ rule: "NF-LG-04", band: "fail", page: 1, evidence: "143.00 CSS px wide, minimum 144 CSS px." }] },
    } as never);

    const system = createPgScoringStore({ db: tx, bucket: {} as never, actor: SYSTEM_ACTOR, requestId: "measured-test" });
    await system.completeRun({
      runId: runId!, versionId: versionId!, checkType: "logo", modelScore: 100, finalScore: 100, band: "pass", gatesApplied: [], reason: "Compliant.",
      scopeNote: null, uncertainty: "low", modelId: "fixture", promptVersion: "p2", schemaVersion: "1", rawRef: "fixture", reused: false,
      reusedFromResultId: null, marksReliedOn: [],
    }, [], new Date());

    const [result] = await tx.select().from(checkResult).where(eq(checkResult.runId, runId!));
    expect(result).toMatchObject({ modelScore: 100, finalScore: 30, band: "fail", gatesApplied: ["G1"] });
    expect(await tx.select().from(finding).where(eq(finding.resultId, result!.id))).toMatchObject([{ kind: "violation", ruleId }]);
  }));
});
