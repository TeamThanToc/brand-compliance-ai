import {
  RulePackSchema, RuleSchema, type PublishRulePackInputSchema, type RuleClassificationSchema,
} from "@bcai/contracts";
import { schema, type Db } from "@bcai/db";
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { flagDraftMismatches } from "../../../../../packages/domain/src/rules/extraction.js";
import { canPublishRules, packManifest } from "../../../../../packages/domain/src/rules/pack-manifest.js";
import type { Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { guidelineDto } from "./guidelines.js";

type Tx = Pick<Db, "select" | "insert" | "update">;
type Rule = typeof schema.rule.$inferSelect;
type Pack = typeof schema.rulePack.$inferSelect;
type Classification = z.infer<typeof RuleClassificationSchema>;
type PackInput = z.infer<typeof PublishRulePackInputSchema>;
type ReadPages = (key: string) => Promise<readonly string[]>;

const iso = (timestamp: string | null) => timestamp ? new Date(timestamp).toISOString() : null;

function ruleDto(rule: Rule, pageTexts: readonly string[]) {
  const [checked] = flagDraftMismatches([rule], pageTexts);
  const textMismatchFlag = pageTexts.length === 0 && rule.status !== "draft" ? false : checked!.textMismatchFlag;
  return RuleSchema.parse({
    ...checked,
    textMismatchFlag,
    howToCheck: rule.howToCheck ?? "",
    testCase: rule.testCase ?? "",
    approvedAt: iso(rule.approvedAt),
  });
}

function packDto(pack: Pack, ruleIds: string[]) {
  return RulePackSchema.parse({
    ...pack,
    ruleIds,
    validFrom: iso(pack.validFrom),
    validUntil: iso(pack.validUntil),
    publishedAt: iso(pack.publishedAt),
  });
}

function audit(tx: Tx, actor: Session, requestId: string, action: string, detail: Record<string, unknown>, reason: string | null = null) {
  return tx.insert(schema.auditEvent).values({
    actorId: actor.userId, actorRoles: ["org_admin"], requestId, action, detail, reason, outcome: "ok",
  });
}

async function pagesForRule(db: Tx, rule: Rule, readPages: ReadPages) {
  const [guideline] = await db.select().from(schema.guideline).where(eq(schema.guideline.id, rule.guidelineId));
  if (!guideline) throw new ApiFailure("NOT_FOUND");
  return readPages(guideline.pageTextsR2Key);
}

export async function guidelineRules(db: Db, guidelineId: string, readPages: ReadPages) {
  const [guideline] = await db.select().from(schema.guideline).where(eq(schema.guideline.id, guidelineId));
  if (!guideline) throw new ApiFailure("NOT_FOUND");
  const [rules, pageTexts] = await Promise.all([
    db.select().from(schema.rule).where(eq(schema.rule.guidelineId, guidelineId)).orderBy(asc(schema.rule.page), asc(schema.rule.code)),
    readPages(guideline.pageTextsR2Key),
  ]);
  return { guideline: guidelineDto(guideline), rules: rules.map((rule) => ruleDto(rule, pageTexts)) };
}

async function lockRule(tx: Tx, ruleId: string) {
  const [rule] = await tx.select().from(schema.rule).where(eq(schema.rule.id, ruleId)).for("update");
  if (!rule) throw new ApiFailure("NOT_FOUND");
  return rule;
}

export async function changeDraftRule(
  db: Db, actor: Session, requestId: string, ruleId: string,
  input: Partial<Classification> & { standardText?: string }, readPages: ReadPages,
) {
  return db.transaction(async (tx) => {
    const rule = await lockRule(tx, ruleId);
    if (rule.status !== "draft") throw new ApiFailure("INVALID_TRANSITION");
    const standardText = input.standardText?.trim();
    if (input.standardText !== undefined && !standardText) throw new ApiFailure("VALIDATION_FAILED");
    if (Object.keys(input).length === 0) throw new ApiFailure("VALIDATION_FAILED");
    const changes = { ...input, standardText };
    const [row] = await tx.update(schema.rule).set(changes).where(eq(schema.rule.id, ruleId)).returning();
    if (!row) throw new ApiFailure("NOT_FOUND");
    await audit(tx, actor, requestId, "RULE_UPDATED", {
      ruleId,
      guidelineId: rule.guidelineId,
      fields: Object.keys(input),
      standardTextChanged: standardText !== undefined && standardText !== rule.standardText,
    });
    return ruleDto(row, await pagesForRule(tx, row, readPages));
  });
}

export async function approveDraftRule(
  db: Db, actor: Session, requestId: string, ruleId: string, classification: Classification, now: Date, readPages: ReadPages,
) {
  return db.transaction(async (tx) => {
    const rule = await lockRule(tx, ruleId);
    if (rule.status !== "draft") throw new ApiFailure("INVALID_TRANSITION");
    const [row] = await tx.update(schema.rule).set({
      ...classification, status: "approved", approvedAt: now.toISOString(), approvedBy: actor.userId,
    }).where(eq(schema.rule.id, ruleId)).returning();
    if (!row) throw new ApiFailure("NOT_FOUND");
    await audit(tx, actor, requestId, "RULE_APPROVED", { ruleId, guidelineId: rule.guidelineId });
    return ruleDto(row, await pagesForRule(tx, row, readPages));
  });
}

export async function retireApprovedRule(db: Db, actor: Session, requestId: string, ruleId: string, readPages: ReadPages) {
  return db.transaction(async (tx) => {
    const rule = await lockRule(tx, ruleId);
    if (rule.status !== "approved") throw new ApiFailure("INVALID_TRANSITION");
    const [row] = await tx.update(schema.rule).set({ status: "retired" }).where(eq(schema.rule.id, ruleId)).returning();
    if (!row) throw new ApiFailure("NOT_FOUND");
    await audit(tx, actor, requestId, "RULE_RETIRED", { ruleId, guidelineId: rule.guidelineId });
    return ruleDto(row, await pagesForRule(tx, row, readPages));
  });
}

export async function listPacks(db: Db, actor: Session) {
  const packs = await db.select().from(schema.rulePack)
    .where(actor.orgRole === "org_admin" ? undefined : eq(schema.rulePack.status, "published"))
    .orderBy(desc(schema.rulePack.publishedAt));
  if (!packs.length) return [];
  const membership = await db.select().from(schema.packRule).where(inArray(schema.packRule.packId, packs.map((pack) => pack.id)));
  return packs.map((pack) => packDto(pack, membership.filter((row) => row.packId === pack.id).map((row) => row.ruleId)));
}

export function publishPack(db: Db, actor: Session, requestId: string, input: PackInput, now: Date) {
  return db.transaction(async (tx) => {
    const code = input.code.trim();
    if (!code || (input.validUntil && Date.parse(input.validUntil) <= Date.parse(input.validFrom))) {
      throw new ApiFailure("VALIDATION_FAILED");
    }
    const ruleIds = [...new Set(input.ruleIds)];
    const rules = await tx.select().from(schema.rule).where(inArray(schema.rule.id, ruleIds)).orderBy(asc(schema.rule.id)).for("update");
    if (rules.length !== ruleIds.length || !canPublishRules(rules)) {
      throw new ApiFailure("INVALID_TRANSITION", "A pack can contain approved asset rules only.");
    }
    const manifest = await packManifest(rules, input.qaCaseRefs);
    const [draft] = await tx.insert(schema.rulePack).values({
      code, market: input.market, version: input.version, channels: [...new Set(input.channels)],
      status: "draft", validFrom: input.validFrom, validUntil: input.validUntil ?? null,
    }).onConflictDoNothing({ target: [schema.rulePack.code, schema.rulePack.version] }).returning();
    if (!draft) throw new ApiFailure("VALIDATION_FAILED", "That pack version already exists.");
    await tx.insert(schema.packRule).values(ruleIds.map((ruleId) => ({ packId: draft.id, ruleId })));
    const [pack] = await tx.update(schema.rulePack)
      .set({ status: "published", publishedAt: now.toISOString(), publishedBy: actor.userId, manifest })
      .where(eq(schema.rulePack.id, draft.id)).returning();
    if (!pack) throw new ApiFailure("INTERNAL");
    await audit(tx, actor, requestId, "RULE_PACK_PUBLISHED", { packId: pack.id, code, version: pack.version });
    return packDto(pack, ruleIds);
  });
}

export function revokePack(db: Db, actor: Session, requestId: string, packId: string, reason: string) {
  return db.transaction(async (tx) => {
    const note = reason.trim();
    if (!note) throw new ApiFailure("VALIDATION_FAILED");
    const [current] = await tx.select().from(schema.rulePack).where(eq(schema.rulePack.id, packId)).for("update");
    if (!current) throw new ApiFailure("NOT_FOUND");
    if (current.status !== "published") throw new ApiFailure("INVALID_TRANSITION");
    const [pack] = await tx.update(schema.rulePack).set({ status: "revoked", revokedReason: note })
      .where(eq(schema.rulePack.id, packId)).returning();
    if (!pack) throw new ApiFailure("NOT_FOUND");
    const rows = await tx.select().from(schema.packRule).where(eq(schema.packRule.packId, packId));
    await audit(tx, actor, requestId, "RULE_PACK_REVOKED", { packId }, note);
    return packDto(pack, rows.map((row) => row.ruleId));
  });
}
