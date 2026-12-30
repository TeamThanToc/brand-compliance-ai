import {
  AssetVersionSchema,
  CampaignSchema,
  FindingSchema,
  VersionDetailResponseSchema,
  type AssetVersion,
  type Band,
  type CheckType,
  type Role,
  type VersionDetailResponse,
} from "@bcai/contracts";
import { schema, type Db } from "@bcai/db";
import { safeRunErrorMessage } from "@bcai/llm";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { summarizeVersionOrder } from "../../../../../packages/domain/src/assets/version-order.js";
import { toSgt } from "../../../../../packages/domain/src/history/index.js";
import type { Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { versionMeasurements } from "../review/measurements.js";

type AssetRecord = typeof schema.asset.$inferSelect;
type VersionRecord = typeof schema.assetVersion.$inferSelect;
export type AssetQuery = Pick<Db, "select" | "insert" | "update">;

const IN_FLIGHT = new Set<AssetVersion["status"]>(["draft", "scoring", "in_review"]);
const RANK: Record<Band, number> = { fail: 0, review: 1, pass: 2, na: 3 };

export const iso = (timestamp: string) => new Date(timestamp).toISOString();
const isoOrNull = (timestamp: string | null) => timestamp === null ? null : iso(timestamp);

export function publicVersion(record: VersionRecord, asset: AssetRecord, overallBand: Band | null = null): AssetVersion {
  return AssetVersionSchema.parse({
    ...record,
    displayRef: asset.displayId + " v" + record.versionNo,
    fileName: record.originalName,
    createdAt: iso(record.createdAt),
    submittedAt: isoOrNull(record.submittedAt),
    statusChangedAt: iso(record.statusChangedAt),
    overallBand,
  });
}

async function readRoles(db: AssetQuery, campaignId: string, userId: string): Promise<Role[]> {
  const rows = await db.select({ role: schema.campaignMember.role }).from(schema.campaignMember)
    .where(and(eq(schema.campaignMember.campaignId, campaignId), eq(schema.campaignMember.userId, userId)));
  return rows.map((row) => row.role);
}

export async function readAsset(
  db: AssetQuery,
  actor: Session,
  assetId: string,
  options: { campaignId?: string; lock?: boolean } = {},
) {
  const query = db
    .select({ asset: schema.asset, campaign: schema.campaign, ownerName: schema.user.displayName })
    .from(schema.asset)
    .innerJoin(schema.campaign, eq(schema.campaign.id, schema.asset.campaignId))
    .innerJoin(schema.user, eq(schema.user.id, schema.campaign.ownerId))
    .where(and(eq(schema.asset.id, assetId), options.campaignId ? eq(schema.campaign.id, options.campaignId) : undefined));
  const [context] = options.lock ? await query.for("update", { of: schema.asset }) : await query;
  if (!context) throw new ApiFailure("NOT_FOUND");

  const roles = await readRoles(db, context.campaign.id, actor.userId);
  if (roles.length === 0 && actor.orgRole !== "org_admin") throw new ApiFailure("NOT_FOUND");
  return { ...context, roles };
}

export async function readVersion(db: AssetQuery, actor: Session, versionId: string, lock = false) {
  const [first] = await db.select().from(schema.assetVersion).where(eq(schema.assetVersion.id, versionId));
  if (!first) throw new ApiFailure("NOT_FOUND");
  const context = await readAsset(db, actor, first.assetId, { lock });
  if (!lock) return { ...context, version: first };

  const [version] = await db.select().from(schema.assetVersion).where(eq(schema.assetVersion.id, versionId)).for("update");
  if (!version) throw new ApiFailure("NOT_FOUND");
  return { ...context, version };
}

export async function latestVersion(db: AssetQuery, assetId: string) {
  const [version] = await db.select().from(schema.assetVersion)
    .where(and(eq(schema.assetVersion.assetId, assetId), ne(schema.assetVersion.status, "discarded")))
    .orderBy(desc(schema.assetVersion.versionNo))
    .limit(1);
  return version;
}

type CampaignRecord = typeof schema.campaign.$inferSelect;
export function uploadBlock(roles: readonly Role[], campaign: CampaignRecord, latest: VersionRecord | undefined, now: Date) {
  if (!roles.includes("maker")) return "FORBIDDEN";
  if (campaign.status !== "active" || new Date(campaign.endsAt) <= now) return "CAMPAIGN_INACTIVE";
  if (latest && IN_FLIGHT.has(latest.status)) return "VERSION_IN_FLIGHT";
  return null;
}

const BLOCK_REASON = {
  FORBIDDEN: "Only a Maker of this campaign can upload a version.",
  CAMPAIGN_INACTIVE: "The campaign is not active.",
  VERSION_IN_FLIGHT: "A version is still in progress.",
} as const;

function publicCampaign(context: { campaign: CampaignRecord; ownerName: string }) {
  const { campaign, ownerName } = context;
  return CampaignSchema.parse({
    ...campaign,
    ownerName,
    createdAt: iso(campaign.createdAt),
    endsAt: iso(campaign.endsAt),
    reviewDeadline: isoOrNull(campaign.reviewDeadline),
  });
}

type Bands = VersionDetailResponse["effectiveBands"];
const emptyBands = (): Bands => ({ logo: null, brand: null, mas: null, overall: null });

async function effectiveBands(db: AssetQuery, versionIds: string[]) {
  const byVersion = new Map<string, Bands>();
  if (versionIds.length === 0) return byVersion;
  const rows = await db
    .select({
      versionId: schema.checkRun.versionId,
      checkType: schema.checkRun.checkType,
      status: schema.checkRun.status,
      band: schema.checkResult.band,
    })
    .from(schema.checkRun)
    .leftJoin(schema.checkResult, eq(schema.checkResult.runId, schema.checkRun.id))
    .where(inArray(schema.checkRun.versionId, versionIds))
    .orderBy(desc(schema.checkRun.round));
  const decisions = await db.select().from(schema.decision)
    .where(and(inArray(schema.decision.versionId, versionIds), eq(schema.decision.kind, "override")))
    .orderBy(desc(schema.decision.createdAt));

  const seen = new Set<string>();
  for (const row of rows) {
    const key = row.versionId + ":" + row.checkType;
    if (seen.has(key)) continue;
    seen.add(key);
    const bands = byVersion.get(row.versionId) ?? emptyBands();
    const override = decisions.find((decision) => decision.versionId === row.versionId && decision.checkType === row.checkType);
    bands[row.checkType] = row.status === "na" ? "na" : override?.toBand ?? row.band;
    byVersion.set(row.versionId, bands);
  }
  for (const bands of byVersion.values()) {
    const checks: CheckType[] = ["logo", "brand", "mas"];
    const values = checks.map((check) => bands[check]).filter((band): band is Band => band !== null);
    if (values.length === checks.length) bands.overall = values.toSorted((a, b) => RANK[a] - RANK[b])[0] ?? null;
  }
  return byVersion;
}

export async function listVersions(db: AssetQuery, actor: Session, campaignId: string, assetId: string, now: Date) {
  const context = await readAsset(db, actor, assetId, { campaignId });
  const rows = await db.select({ version: schema.assetVersion, preparerName: schema.user.displayName })
    .from(schema.assetVersion)
    .innerJoin(schema.user, eq(schema.user.id, schema.assetVersion.preparedBy))
    .where(eq(schema.assetVersion.assetId, assetId));
  const rollups = await effectiveBands(db, rows.map(({ version }) => version.id));
  const names = new Map(rows.map(({ version, preparerName }) => [version.id, preparerName]));
  const summaries = summarizeVersionOrder(rows.map(({ version }) => version));
  const latest = summaries.find((entry) => entry.isLatest)?.version;
  const block = uploadBlock(context.roles, context.campaign, latest, now);

  return {
    asset: { ...context.asset, createdAt: iso(context.asset.createdAt) },
    campaign: publicCampaign(context),
    versions: summaries.map(({ version, isLatest, isSuperseded }) => ({
      version: publicVersion(version, context.asset, rollups.get(version.id)?.overall),
      preparerName: names.get(version.id) ?? "Former member",
      isLatest,
      isSuperseded,
    })),
    canCreateNewVersion: block === null,
    newVersionBlockedReason: block === null ? null : BLOCK_REASON[block],
  };
}


type FindingRecord = typeof schema.finding.$inferSelect;

/** Normalized region for stored findings (fills optional model `region.label` for NormalizedRegionSchema). */
export function normalizeStoredRegion(region: unknown, page: number | null | undefined) {
  const raw = region && typeof region === "object" ? region as Record<string, unknown> : {};
  const label = typeof raw.label === "string" && raw.label.trim().length > 0 ? raw.label.trim() : `Page ${page ?? 1}`;
  return {
    x: typeof raw.x === "number" ? raw.x : 0,
    y: typeof raw.y === "number" ? raw.y : 0,
    width: typeof raw.width === "number" ? raw.width : 1,
    height: typeof raw.height === "number" ? raw.height : 1,
    label,
  };
}

export function serializeStoredFinding(finding: FindingRecord, ruleCode: string | null) {
  const page = finding.page ?? 1;
  return FindingSchema.parse({
    ...finding,
    page,
    region: normalizeStoredRegion(finding.region, page),
    severity: finding.severity ?? "minor",
    ruleCode,
  });
}

export async function versionDetail(db: AssetQuery, actor: Session, versionId: string): Promise<VersionDetailResponse> {
  const context = await readVersion(db, actor, versionId);
  const { version, asset, roles } = context;
  const [latest, preparers, claims, runs, results, findings, decisions, history, rollups] = await Promise.all([
    latestVersion(db, asset.id),
    db.select({ name: schema.user.displayName }).from(schema.user).where(eq(schema.user.id, version.preparedBy)),
    db.select().from(schema.claim).where(eq(schema.claim.versionId, versionId)).orderBy(asc(schema.claim.createdAt)),
    db.select().from(schema.checkRun).where(eq(schema.checkRun.versionId, versionId)).orderBy(asc(schema.checkRun.round)),
    db.select().from(schema.checkResult).where(eq(schema.checkResult.versionId, versionId)),
    db.select({ finding: schema.finding, ruleCode: schema.rule.code }).from(schema.finding)
      .innerJoin(schema.checkResult, eq(schema.checkResult.id, schema.finding.resultId))
      .leftJoin(schema.rule, eq(schema.rule.id, schema.finding.ruleId))
      .where(eq(schema.checkResult.versionId, versionId)),
    db.select().from(schema.decision).where(eq(schema.decision.versionId, versionId)).orderBy(asc(schema.decision.createdAt)),
    db.select({ event: schema.auditEvent, actorName: schema.user.displayName }).from(schema.auditEvent)
      .leftJoin(schema.user, eq(schema.user.id, schema.auditEvent.actorId))
      .where(and(
        eq(schema.auditEvent.versionId, versionId),
        actor.orgRole === "org_admin" || roles.includes("admin") ? undefined : eq(schema.auditEvent.outcome, "ok"),
      ))
      .orderBy(desc(schema.auditEvent.at)).limit(5),
    effectiveBands(db, [versionId]),
  ]);
  const bands = rollups.get(versionId) ?? emptyBands();
  const isLatest = latest?.id === versionId;
  // Every pack the runs used, revoked ones included, so the page never shows a pack as an id (bug report item 12).
  const packIds = [...new Set(runs.map((run) => run.packId).filter((id): id is string => Boolean(id)))];
  const [packs, releases] = await Promise.all([
    packIds.length
      ? db.select({ id: schema.rulePack.id, code: schema.rulePack.code, version: schema.rulePack.version, status: schema.rulePack.status })
        .from(schema.rulePack).where(inArray(schema.rulePack.id, packIds))
      : Promise.resolve([]),
    db.select({ id: schema.release.id }).from(schema.release).where(eq(schema.release.versionId, versionId)),
  ]);
  return VersionDetailResponseSchema.parse({
    campaign: publicCampaign(context),
    asset: { ...asset, createdAt: iso(asset.createdAt) },
    version: publicVersion(version, asset, bands.overall),
    preparerName: preparers[0]?.name ?? "Former member",
    isLatest,
    isSuperseded: version.status === "approved" && !isLatest,
    claims: claims.map((claim) => ({ ...claim, validUntil: isoOrNull(claim.validUntil) })),
    runs: runs.map((run) => ({
      ...run,
      packId: run.packId ?? "",
      attempts: Math.min(run.attempts, 3),
      errorMessage: run.errorCode ? safeRunErrorMessage(run.errorCode) : run.errorMessage,
      createdAt: iso(run.createdAt),
      settledAt: isoOrNull(run.settledAt),
    })),
    results: results.map((result) => ({
      ...result,
      gatesApplied: result.gatesApplied as VersionDetailResponse["results"][number]["gatesApplied"],
      scopeNote: result.checkType === "mas" && (version.channel === "print" || version.channel === "event")
        ? "FSG-03 formally covers digital media; applied to all channels by client decision"
        : null,
      createdAt: iso(result.createdAt),
    })),
    findings: findings.map(({ finding, ruleCode }) => serializeStoredFinding(finding, ruleCode)),
    decisions: decisions.map(({ detail, ...decision }) => {
      const ids = detail && typeof detail === "object" && "tickedManualFindingIds" in detail ? detail.tickedManualFindingIds : [];
      return {
        ...decision,
        tickedManualFindingIds: Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [],
        createdAt: iso(decision.createdAt),
      };
    }),
    effectiveBands: bands,
    historyPreview: history.map(({ event, actorName }) => ({
      ...event,
      at: iso(event.at),
      // Same "2026-12-17 12:41:14 SGT" form as the Activity page (FR-HIST-02).
      atSgt: toSgt(iso(event.at)),
      actorId: event.actorId ?? "system",
      actorName: actorName ?? "System",
      actorRoles: event.actorRoles.filter((role): role is VersionDetailResponse["historyPreview"][number]["actorRoles"][number] =>
        role === "maker" || role === "checker" || role === "admin" || role === "org_admin" || role === "system"),
      detail: event.detail && typeof event.detail === "object" && !Array.isArray(event.detail) ? event.detail as Record<string, unknown> : {},
      displayRef: asset.displayId + " v" + version.versionNo,
    })),
    packs: packIds.flatMap((id) => packs.filter((pack) => pack.id === id)),
    releaseId: releases[0]?.id ?? null,
    measurements: await versionMeasurements(db, versionId, version.channel, version.intent),
  });
}

/** A claim's stored source file, for a member of the version's campaign (FR-ASSET-03, ADR-067). */
export async function readClaimSource(db: AssetQuery, actor: Session, versionId: string, claimId: string) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(versionId) || !uuid.test(claimId)) throw new ApiFailure("NOT_FOUND");
  const { version } = await readVersion(db, actor, versionId);
  const [claim] = await db.select({ key: schema.claim.sourceR2Key, name: schema.claim.sourceFileName }).from(schema.claim)
    .where(and(eq(schema.claim.id, claimId), eq(schema.claim.versionId, version.id)));
  if (!claim?.key) throw new ApiFailure("NOT_FOUND");
  return { key: claim.key, name: claim.name ?? "claim-source" };
}
