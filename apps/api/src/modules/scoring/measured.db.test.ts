import { createDb, schema, uuidv7, type Db } from "@bcai/db";
import { PROMPT_VERSION, type NewResult } from "@bcai/llm";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { measurementsKeyOf } from "../../../../../packages/domain/src/scoring/measured.js";
import { SYSTEM_ACTOR } from "../history/record.js";
import { createPgScoringStore } from "./store.js";

const node = globalThis as { process?: { env: Record<string, string | undefined> } };
const databaseUrl = node.process?.env.REVIEW_TEST_DATABASE_URL;
const at = new Date().toISOString();
const SMALL = { rule: "NF-LG-04", result: "fail" as const, page: 1, evidence: "The logo is 159.0 CSS px wide." };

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

/** One file as two assets of one campaign and pack; only the first was submitted with a measurement. */
async function setup(tx: Db) {
  const { user, campaign, asset, assetVersion, guideline, rule, rulePack, packRule, checkRun, auditEvent } = schema;
  const [maker, campaignId, assetId, otherAssetId, first, second, guidelineId, ruleId, packId, runId, secondRun] = Array.from({ length: 11 }, () => uuidv7()) as [string, string, string, string, string, string, string, string, string, string, string];
  await tx.insert(user).values({ id: maker, name: "Fixture", displayName: "Fixture", email: `${maker}@example.com` });
  await tx.insert(campaign).values({ id: campaignId, name: "Measured fixture " + campaignId, ownerId: maker, createdBy: maker, endsAt: "2030-01-01T00:00:00Z" });
  await tx.insert(asset).values([assetId, otherAssetId].map((id) => ({ id, campaignId, name: "Fixture", createdBy: maker, versionCounter: 1 })));
  await tx.insert(assetVersion).values([[first, assetId], [second, otherAssetId]].map(([id, ofAsset]) => ({
    id: id!, assetId: ofAsset!, versionNo: 1, status: "scoring" as const, r2Key: "fixtures/" + id, sha256: "a".repeat(64), originalName: "a.png", mime: "image/png" as const,
    sizeBytes: 1, pageCount: 3, preparedBy: maker, channel: "social" as const, intent: "education" as const, statusChangedAt: at,
  })));
  await tx.insert(guideline).values({
    id: guidelineId, code: "G-" + guidelineId.slice(-8), title: "Fixture", versionLabel: "1.0", kind: "brand", language: "en",
    r2Key: "fixtures/g", sha256: "b".repeat(64), originalName: "g.pdf", pageTextsR2Key: "fixtures/g.json", pageCount: 1, createdBy: maker,
  });
  await tx.insert(rule).values({
    id: ruleId, guidelineId, code: "NF-LG-04", title: "Minimum size", standardText: "At least 160 CSS px.", page: 1,
    checkType: "logo", severity: "major", needsManual: true, status: "approved", approvedBy: maker, approvedAt: at,
  });
  await tx.insert(rulePack).values({ id: packId, code: "NF-PACK-" + packId.slice(-8), version: "1.0.0", channels: ["social"], validFrom: at });
  await tx.insert(packRule).values({ packId, ruleId });
  await tx.insert(checkRun).values([[runId, first], [secondRun, second]].map(([id, versionId]) => ({ id, versionId: versionId!, checkType: "logo" as const, status: "running" as const, packId, createdAt: at })));
  await tx.insert(auditEvent).values({
    actorRoles: ["maker"], actorId: maker, action: "VERSION_SUBMITTED", versionId: first, campaignId, assetId, requestId: "measured-test", outcome: "ok", detail: { measurements: [SMALL] },
  } as never);
  return { campaignId, first, second, runId };
}

describe.skipIf(!databaseUrl)("FR-SCORE-05 measurements in the database (ADR-071)", () => {
  it("AC-SCORE-05.5 the scoring job reads what Submit stored, with the page count; none stored means none measured", () => withRollback(async (tx) => {
    const s = await setup(tx);
    const store = createPgScoringStore({ db: tx, bucket: {} as never, actor: SYSTEM_ACTOR, requestId: "measured-test" });
    expect(await store.getVersion(s.first)).toMatchObject({ pageCount: 3, measurements: [SMALL] });
    expect(await store.getVersion(s.second)).toMatchObject({ pageCount: 3, measurements: [] });
  }));

  it("AC-REVIEW-04.1 a result carries the database's time, as decisions do, so an override made right after it counts", () => withRollback(async (tx) => {
    const s = await setup(tx);
    const store = createPgScoringStore({ db: tx, bucket: {} as never, actor: SYSTEM_ACTOR, requestId: "measured-test" });
    const anHourAhead = new Date(Date.now() + 3_600_000);
    await store.completeRun({
      runId: s.runId, versionId: s.first, checkType: "logo", modelScore: 100, finalScore: 30, band: "fail", gatesApplied: ["G1"], reason: "Measured.",
      scopeNote: null, uncertainty: "low", modelId: "fixture", promptVersion: PROMPT_VERSION, schemaVersion: "1", rawRef: "fixture", reused: false, reusedFromResultId: null, marksReliedOn: [],
    }, [], anHourAhead);
    const { rows } = await tx.execute(sql`select created_at <= clock_timestamp() as "past" from check_result where run_id = ${s.runId}`);
    expect(rows).toEqual([{ past: true }]);
  }));

  it("AC-SCORE-12.1 an earlier result of the same file is reused only for the same measurements", () => withRollback(async (tx) => {
    const s = await setup(tx);
    const store = createPgScoringStore({ db: tx, bucket: {} as never, actor: SYSTEM_ACTOR, requestId: "measured-test" });
    const result: NewResult = {
      runId: s.runId, versionId: s.first, checkType: "logo", modelScore: 100, finalScore: 30, band: "fail", gatesApplied: ["G1"], reason: "Measured.",
      scopeNote: null, uncertainty: "low", modelId: "fixture", promptVersion: PROMPT_VERSION, schemaVersion: "1", rawRef: "fixture", reused: false, reusedFromResultId: null, marksReliedOn: [],
    };
    await store.completeRun(result, [], new Date());
    const version = (await store.getVersion(s.second))!;
    const key = { campaignId: s.campaignId, sha256: version.sha256, checkType: "logo" as const, packKey: version.packKey, promptVersion: PROMPT_VERSION, modelId: "fixture" };
    expect(await store.findReusable({ ...key, measurementsKey: measurementsKeyOf([SMALL]) })).toMatchObject({ finalScore: 30 });
    expect(await store.findReusable({ ...key, measurementsKey: measurementsKeyOf([]) })).toBeNull();
  }));
});
