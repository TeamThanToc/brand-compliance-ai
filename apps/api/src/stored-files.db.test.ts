// Owner: Leader (Ownership.md). Who may read stored evidence, claim sources and guideline PDFs (ADR-067).
// Needs a Postgres with the migrations applied (CI_DATABASE_URL); each test runs in a rolled-back
// transaction with fresh ids and @example.com emails (ADR-022).
import { createDb, schema, uuidv7, type Db } from "@bcai/db";
import { afterAll, describe, expect, it } from "vitest";
import { readClaimSource } from "./modules/assets/data.js";
import { readDecisionEvidence } from "./modules/review/evidence.js";
import { readGuidelineFile } from "./modules/rules/guidelines.js";

const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;
class Rollback extends Error {}
const member = (userId: string) => ({ userId, orgRole: "member" as const });

async function seed(tx: Db) {
  const [maker, checker, admin, outsider] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
  await tx.insert(schema.user).values([maker, checker, admin, outsider].map((id, i) => ({
    id, name: `Files fixture ${i}`, displayName: `Files fixture ${i}`, email: `${id}@example.com`,
  })));
  const campaignId = uuidv7();
  await tx.insert(schema.campaign).values({ id: campaignId, name: `Files ${campaignId.slice(-6)}`, ownerId: admin, createdBy: admin, endsAt: "2027-12-31T12:00:00Z" });
  await tx.insert(schema.campaignMember).values([
    { campaignId, userId: maker, role: "maker", grantedBy: admin },
    { campaignId, userId: checker, role: "checker", grantedBy: admin },
    { campaignId, userId: admin, role: "admin", grantedBy: admin },
  ]);
  const assetId = uuidv7();
  await tx.insert(schema.asset).values({ id: assetId, campaignId, name: "Files fixture artwork", createdBy: maker, versionCounter: 1 });
  const versionId = uuidv7();
  await tx.insert(schema.assetVersion).values({
    id: versionId, assetId, versionNo: 1, status: "draft", r2Key: `fixtures/${versionId}`,
    sha256: "a".repeat(64), originalName: "creative.pdf", mime: "application/pdf", sizeBytes: 128, pageCount: 1, preparedBy: maker,
  });
  return { maker, checker, admin, outsider, versionId };
}

describe.skipIf(!url)("stored files on Postgres (ADR-067)", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  async function inRollback(body: (tx: Db) => Promise<void>) {
    await db.transaction(async (tx) => {
      await body(tx as unknown as Db);
      throw new Rollback();
    }).catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  }

  it("AC-ASSET-03.4 gives a claim's source file to campaign members and refuses outsiders", async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      const claimId = uuidv7();
      await tx.insert(schema.claim).values({
        id: claimId, versionId: s.versionId, text: "0% interest for 30 days", sourceRef: "Rate sheet 2026-12",
        sourceR2Key: `claims/${s.versionId}/${claimId}`, sourceFileName: "rate-sheet.pdf",
      });
      for (const reader of [s.maker, s.checker, s.admin]) {
        expect(await readClaimSource(tx, member(reader), s.versionId, claimId)).toEqual({ key: `claims/${s.versionId}/${claimId}`, name: "rate-sheet.pdf" });
      }
      await expect(readClaimSource(tx, member(s.outsider), s.versionId, claimId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(readClaimSource(tx, member(s.maker), s.versionId, uuidv7())).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  it("AC-REVIEW-04.4 gives an override's evidence to campaign members and refuses outsiders", async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      const decisionId = uuidv7();
      await tx.insert(schema.decision).values({
        id: decisionId, displayId: `DEC-T${decisionId.slice(-6)}`, versionId: s.versionId, kind: "override", actorRole: "checker", checkType: "logo", fromBand: "fail", toBand: "pass",
        comment: "Evidence fixture for the read-back test.", evidenceR2Key: `evidence/${decisionId}/file`, evidenceFileName: "letter.png",
        actorId: s.checker, idempotencyKey: `idem_${decisionId}`,
      });
      expect(await readDecisionEvidence(tx, member(s.admin), decisionId)).toEqual({ key: `evidence/${decisionId}/file`, name: "letter.png" });
      await expect(readDecisionEvidence(tx, member(s.outsider), decisionId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(readDecisionEvidence(tx, member(s.admin), uuidv7())).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  it("AC-RULE-04.3 reads a stored guideline's file key", async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      const guidelineId = uuidv7();
      await tx.insert(schema.guideline).values({
        id: guidelineId, code: "NF-BG", title: "Nera brand guideline", versionLabel: "v9.9", kind: "brand", language: "en",
        r2Key: `guidelines/${guidelineId}.pdf`, sha256: "b".repeat(64), originalName: "nf-bg.pdf",
        pageTextsR2Key: `guidelines/${guidelineId}.json`, pageCount: 3, createdBy: s.admin,
      });
      expect(await readGuidelineFile(tx, guidelineId)).toEqual({ key: `guidelines/${guidelineId}.pdf`, name: "nf-bg.pdf" });
      await expect(readGuidelineFile(tx, uuidv7())).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });
}, 30_000);
