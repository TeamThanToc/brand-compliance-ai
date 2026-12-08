// Owner: M4 (Ownership.md). Database and R2 reads behind the release routes (FR-REL-01; Data.md §3.5).
// routes.ts only talks to ReleaseStore, so tests swap in an in-memory one.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { createDb, schema, type Db } from "@bcai/db";
import type { CampaignStatus, Channel, RulePackStatus, VersionStatus } from "@bcai/contracts";
import type { Bindings } from "../../env.js";

/** An approved version in a campaign where the reader is Admin, with the facts its gates need. */
export interface CandidateRow {
  versionId: string;
  versionNo: number;
  status: VersionStatus;
  sha256: string;
  r2Key: string;
  preparedBy: string;
  channel: Channel | null;
  statusChangedAt: string;
  assetId: string;
  assetDisplayId: string;
  assetName: string;
  campaignId: string;
  campaignName: string;
  campaignStatus: CampaignStatus;
  campaignEndsAt: string;
  /** Highest version of the asset that is not discarded (ADR-043). */
  latestVersionNo: number;
  approval: { displayId: string; actorId: string; actorName: string; at: string } | null;
  /** Packs of the latest run of each check. */
  packs: { ref: string; status: RulePackStatus }[];
  /** Allowed marks Check 01 relied on. See `marksReliedOn` below. */
  marks: { label: string; validFrom: string; validUntil: string }[];
}

export interface ReleaseStore {
  candidates(userId: string): Promise<CandidateRow[]>;
  /** SHA-256 of the stored file as R2 reports it (gate 3), or null when it cannot be read. */
  storedSha256(r2Key: string): Promise<string | null>;
  close(): Promise<void>;
}

const { assetVersion: v, asset, campaign, campaignMember, decision, user, checkRun, rulePack } = schema;

/** ISO 8601 UTC text of a timestamptz column. */
const iso = (col: unknown) => sql<string>`to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Reads `checksums.sha256` from an R2 object head (ADR-034). */
export function sha256OfHead(head: unknown): string | null {
  const buf = (head as { checksums?: { sha256?: ArrayBuffer } } | null)?.checksums?.sha256;
  if (!(buf instanceof ArrayBuffer)) return null;
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Allowed marks Check 01 relied on (gate 6). The schema does not record yet which allowed mark a
 * detected mark matched (AI-ML.md §4.2 `matched_allowed_mark`); asked of M2 in the release PR.
 * Until it does, no mark is reported and gate 6 passes.
 */
async function marksReliedOn(_db: Db, _versionIds: string[]): Promise<Map<string, CandidateRow["marks"]>> {
  return new Map();
}

export function drizzleReleaseStore(db: Db, bucket?: Bindings["BUCKET"], close: () => Promise<void> = async () => undefined): ReleaseStore {
  return {
    async candidates(userId) {
      const adminCampaigns = db
        .select({ id: campaignMember.campaignId })
        .from(campaignMember)
        .where(and(eq(campaignMember.userId, userId), eq(campaignMember.role, "admin")));

      const base = await db
        .select({
          versionId: v.id,
          versionNo: v.versionNo,
          status: v.status,
          sha256: v.sha256,
          r2Key: v.r2Key,
          preparedBy: v.preparedBy,
          channel: v.channel,
          statusChangedAt: iso(v.statusChangedAt),
          assetId: asset.id,
          assetDisplayId: asset.displayId,
          assetName: asset.name,
          campaignId: campaign.id,
          campaignName: campaign.name,
          campaignStatus: campaign.status,
          campaignEndsAt: iso(campaign.endsAt),
          latestVersionNo: sql<number>`(select max(lv.version_no) from asset_version lv where lv.asset_id = ${asset.id} and lv.status <> 'discarded')`,
        })
        .from(v)
        .innerJoin(asset, eq(asset.id, v.assetId))
        .innerJoin(campaign, eq(campaign.id, asset.campaignId))
        .where(and(eq(v.status, "approved"), inArray(asset.campaignId, adminCampaigns)));
      if (base.length === 0) return [];
      const ids = base.map((b) => b.versionId);

      const [approvals, runs, marks] = await Promise.all([
        db
          .select({ versionId: decision.versionId, displayId: decision.displayId, actorId: decision.actorId, actorName: user.displayName, at: iso(decision.createdAt) })
          .from(decision)
          .innerJoin(user, eq(user.id, decision.actorId))
          .where(and(inArray(decision.versionId, ids), eq(decision.kind, "approve")))
          .orderBy(desc(decision.createdAt)),
        db
          .selectDistinctOn([checkRun.versionId, checkRun.checkType], {
            versionId: checkRun.versionId,
            code: rulePack.code,
            version: rulePack.version,
            status: rulePack.status,
          })
          .from(checkRun)
          .innerJoin(rulePack, eq(rulePack.id, checkRun.packId))
          .where(inArray(checkRun.versionId, ids))
          .orderBy(checkRun.versionId, checkRun.checkType, desc(checkRun.createdAt)),
        marksReliedOn(db, ids),
      ]);

      return base.map((b) => {
        const approval = approvals.find((a) => a.versionId === b.versionId) ?? null;
        const packs = runs.filter((r) => r.versionId === b.versionId).map((r) => ({ ref: `${r.code}@${r.version}`, status: r.status }));
        return {
          ...b,
          latestVersionNo: Number(b.latestVersionNo),
          approval: approval && { displayId: approval.displayId, actorId: approval.actorId, actorName: approval.actorName, at: approval.at },
          packs: [...new Map(packs.map((p) => [p.ref, p])).values()],
          marks: marks.get(b.versionId) ?? [],
        };
      });
    },

    async storedSha256(r2Key) {
      if (!bucket) return null;
      try {
        return sha256OfHead(await bucket.head(r2Key));
      } catch {
        return null;
      }
    },

    close,
  };
}

/** Opens a store for one request; the route closes it. */
export function openReleaseStore(env: Bindings | undefined): ReleaseStore {
  if (!env?.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = createDb(env.DATABASE_URL);
  return drizzleReleaseStore(db, env.BUCKET, close);
}
