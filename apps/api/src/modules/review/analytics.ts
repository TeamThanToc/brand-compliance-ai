import type { CheckType, OverrideRateAnalyticsResponse, OverrideRateRow, TopOverriddenRule } from "@bcai/contracts";
import { schema, type Db } from "@bcai/db";
import { and, desc, eq, gte, inArray, lte, or } from "drizzle-orm";
import type { Bindings, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { withReviewDb } from "./review-db.js";

const { asset, assetVersion, campaignMember, checkResult, checkRun, decision, finding, rule, rulePack } = schema;
const VERSION_DECISIONS = ["approve", "reject"] as const;

export type ReviewedCheck = {
  resultId: string;
  checkType: CheckType;
  promptVersion: string;
  packCode: string;
  packVersion: string;
  override: TopOverriddenRule["decisionRefs"][number] | null;
  ruleCode: string | null;
  ruleTitle: string | null;
};

export function summarizeOverrideRate(checks: readonly ReviewedCheck[]): OverrideRateAnalyticsResponse {
  const groups = new Map<string, OverrideRateRow>();
  const seenResults = new Set<string>();
  const seenOverrides = new Set<string>();
  const top = new Map<string, TopOverriddenRule>();

  for (const check of checks) {
    const { checkType, promptVersion, packCode, packVersion, resultId, override, ruleCode, ruleTitle } = check;
    const key = JSON.stringify([checkType, promptVersion, packCode, packVersion]);
    let row = groups.get(key);
    if (!row) {
      row = { checkType, promptVersion, packCode, packVersion, reviewedCount: 0, overrideCount: 0, overrideRatePercent: 0 };
      groups.set(key, row);
    }
    if (!seenResults.has(resultId)) {
      row.reviewedCount += 1;
      seenResults.add(resultId);
    }
    if (override && !seenOverrides.has(resultId)) {
      row.overrideCount += 1;
      seenOverrides.add(resultId);
    }
    if (!override || !ruleCode) continue;

    let ruleRow = top.get(ruleCode);
    if (!ruleRow) {
      ruleRow = { ruleCode, ruleTitle: ruleTitle ?? ruleCode, overrideCount: 0, decisionRefs: [] };
      top.set(ruleCode, ruleRow);
    }
    if (!ruleRow.decisionRefs.some((ref) => ref.decisionId === override.decisionId)) {
      ruleRow.decisionRefs.push(override);
      ruleRow.overrideCount += 1;
    }
  }

  const rows = [...groups.values()].map((row) => ({
    ...row,
    overrideRatePercent: Math.round(row.overrideCount * 1000 / row.reviewedCount) / 10,
  }));
  return {
    rows: rows.sort((a, b) => a.checkType.localeCompare(b.checkType) || b.overrideRatePercent - a.overrideRatePercent || a.promptVersion.localeCompare(b.promptVersion) || a.packVersion.localeCompare(b.packVersion)),
    topRules: [...top.values()]
      .sort((a, b) => b.overrideCount - a.overrideCount || a.ruleCode.localeCompare(b.ruleCode))
      .slice(0, 10),
  };
}

async function scopedCampaigns(db: Pick<Db, "select">, session: Session, requested?: string) {
  if (session.orgRole === "org_admin") return requested ? eq(asset.campaignId, requested) : undefined;

  const campaigns = await db.select({ id: campaignMember.campaignId }).from(campaignMember)
    .where(and(
      eq(campaignMember.userId, session.userId),
      eq(campaignMember.role, "admin"),
      requested ? eq(campaignMember.campaignId, requested) : undefined,
    ));
  if (campaigns.length === 0) throw new ApiFailure("FORBIDDEN");
  return inArray(asset.campaignId, campaigns.map(({ id }) => id));
}

type AnalyticsFilters = { campaignId?: string; days?: number };

export async function queryOverrideRate(db: Pick<Db, "select" | "selectDistinctOn">, session: Session, filters: AnalyticsFilters, now: Date): Promise<OverrideRateAnalyticsResponse> {
  const access = await scopedCampaigns(db, session, filters.campaignId);
  const latestRuns = db.selectDistinctOn([checkRun.checkType], {
    id: checkRun.id,
    type: checkRun.checkType,
    status: checkRun.status,
    packId: checkRun.packId,
  }).from(checkRun)
    .where(and(
      eq(checkRun.versionId, decision.versionId),
      lte(checkRun.createdAt, decision.createdAt),
      or(inArray(decision.kind, VERSION_DECISIONS), eq(checkRun.checkType, decision.checkType)),
    ))
    .orderBy(checkRun.checkType, desc(checkRun.round))
    .as("analytics_runs");

  const since = filters.days === undefined
    ? undefined
    : new Date(now.getTime() - filters.days * 86_400_000).toISOString();

  const rows = await db.select({
    decisionId: decision.id,
    displayId: decision.displayId,
    kind: decision.kind,
    versionId: assetVersion.id,
    versionNo: assetVersion.versionNo,
    assetRef: asset.displayId,
    resultId: checkResult.id,
    checkType: latestRuns.type,
    promptVersion: checkResult.promptVersion,
    packCode: rulePack.code,
    packVersion: rulePack.version,
    ruleCode: rule.code,
    ruleTitle: rule.title,
  }).from(decision)
    .innerJoin(assetVersion, eq(assetVersion.id, decision.versionId))
    .innerJoin(asset, eq(asset.id, assetVersion.assetId))
    .innerJoinLateral(latestRuns, eq(latestRuns.status, "succeeded"))
    .innerJoin(checkResult, and(eq(checkResult.runId, latestRuns.id), lte(checkResult.createdAt, decision.createdAt)))
    .leftJoin(rulePack, eq(rulePack.id, latestRuns.packId))
    .leftJoin(finding, and(eq(finding.resultId, checkResult.id), eq(decision.kind, "override")))
    .leftJoin(rule, eq(rule.id, finding.ruleId))
    .where(and(
      access,
      inArray(decision.kind, [...VERSION_DECISIONS, "override"]),
      since ? gte(decision.createdAt, since) : undefined,
      lte(decision.createdAt, now.toISOString()),
    ))
    .orderBy(desc(decision.createdAt), desc(decision.id));

  return summarizeOverrideRate(rows.map((row) => ({
    resultId: row.resultId,
    checkType: row.checkType,
    promptVersion: row.promptVersion,
    packCode: row.packCode ?? "—",
    packVersion: row.packVersion ?? "—",
    override: row.kind === "override" ? {
      decisionId: row.decisionId,
      displayId: row.displayId,
      versionId: row.versionId,
      displayRef: `${row.assetRef} v${row.versionNo}`,
    } : null,
    ruleCode: row.ruleCode,
    ruleTitle: row.ruleTitle,
  })));
}

export const readOverrideRate = (env: Bindings, session: Session, filters: AnalyticsFilters, now: Date) =>
  withReviewDb(env, (db) => queryOverrideRate(db, session, filters, now));
