import { requestDb } from "../../request-db.js";
// Owner: M4 (Ownership.md). Database and R2 reads behind the release routes (FR-REL-01; Data.md §3.5).
// routes.ts only talks to ReleaseStore, so tests swap in an in-memory one.
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { schema, type Db } from "@bcai/db";
import type { Band, CampaignStatus, Channel, CheckType, ReleaseListItem, ReleaseManifest, Role, RulePackStatus, VersionStatus } from "@bcai/contracts";
import type { Bindings, Session } from "../../env.js";
import { recordEvent, recordRefusal, type AuditContext, type AuditEventInput, type DbTx } from "../history/record.js";
import { notifyInTx } from "../notifications/worker.js";
import type { SummaryDecision } from "../../../../../packages/domain/src/release/index.js";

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

/** A release row as stored (Data.md §3.5). */
export interface StoredRelease {
  id: string;
  displayId: string;
  versionId: string;
  approvalId: string;
  packIds: string[];
  sha256: string;
  releasedBy: string;
  releasedAt: string;
  manifest: ReleaseManifest;
  /** `exports/{releaseId}/`, the folder of the export package. */
  exportR2Key: string | null;
}

/** Everything a release attempt reads, with the version and its asset locked (ADR-032). */
export interface ReleaseAttempt {
  campaign: { id: string; name: string; status: CampaignStatus; endsAt: string };
  asset: { id: string; displayId: string; name: string };
  version: { id: string; versionNo: number; status: VersionStatus; sha256: string; r2Key: string; mime: string; sizeBytes: number; originalName: string; preparedBy: string };
  latestVersionNo: number;
  approval: { id: string; displayId: string; actorId: string; actorName: string } | null;
  /** Pack of the latest run of each check. */
  packs: { id: string; ref: string; status: RulePackStatus; checkType: CheckType }[];
  /** Checks whose latest run is N/A. */
  naChecks: CheckType[];
  /** Latest result of each check. */
  results: { checkType: CheckType; band: Exclude<Band, "na">; modelId: string; promptVersion: string; at: string }[];
  overrides: { checkType: CheckType; toBand: Band; at: string }[];
  decisions: SummaryDecision[];
  marks: CandidateRow["marks"];
  releaserName: string;
}

/** The writes of one release, all in one transaction. */
export interface ReleaseTx {
  /** The release of the version if there is one: a repeat or a concurrent release returns it (FR-REL-02). */
  existingRelease(versionId: string): Promise<StoredRelease | null>;
  /** Locks the version and its asset, then reads the attempt; null when the version does not exist. */
  attempt(versionId: string, userId: string): Promise<ReleaseAttempt | null>;
  /** `REL-022`, taken from release_display_seq so the manifest can hold it before the insert. */
  nextDisplayId(): Promise<string>;
  insertRelease(row: StoredRelease): Promise<void>;
  /** approved → released (FR-REL-06). */
  markReleased(versionId: string): Promise<void>;
  recordEvent(ctx: AuditContext, input: AuditEventInput): Promise<void>;
  notifyReleased?(input: { releaseId: string; displayId: string; versionId: string; versionRef: string; actorId: string; appOrigin: string }): Promise<string[]>;
}

/** One object written to R2. */
export interface ExportObject {
  key: string;
  contentType: string;
  /** Text content, or the R2 key to copy from. */
  body: { text: string } | { copyFrom: string };
  /** R2 refuses the write unless the content has this SHA-256 (ADR-034). */
  sha256?: string;
}

export interface ReleaseStore {
  candidates(userId: string): Promise<CandidateRow[]>;
  /** SHA-256 of the stored file as R2 reports it (gate 3), or null when it cannot be read. */
  storedSha256(r2Key: string): Promise<string | null>;
  /** The campaign that owns the version, or null when the version does not exist. */
  campaignOfVersion(versionId: string): Promise<string | null>;
  /** Roles the person holds in the campaign. Until M5's permission matrix lands (#6), read from campaign_member. */
  campaignRoles(campaignId: string, userId: string): Promise<Role[]>;
  transaction<T>(work: (tx: ReleaseTx) => Promise<T>): Promise<T>;
  /**
   * Releases of the campaigns where the person is a campaign admin, every release for an org admin
   * (the roles of SCR-16), newest first: the Released list on SCR-15 (bug report item 2).
   */
  releases(session: Session): Promise<ReleaseListItem[]>;
  releaseById(releaseId: string): Promise<{ release: StoredRelease; campaignId: string; campaignOwnerId?: string; assetId?: string; originalName: string; mime: string } | null>;
  writeExport(objects: ExportObject[]): Promise<void>;
  deleteExport?(keys: string[]): Promise<void>;
  readExportObject?(key: string): Promise<{ body: ReadableStream<Uint8Array>; size?: number } | null>;
  recordExport?(ctx: AuditContext, input: AuditEventInput): Promise<void>;
  recordRefusal(ctx: AuditContext, input: AuditEventInput & { outcome: "denied" | "blocked" }): Promise<void>;
  close(): Promise<void>;
}

/** The R2 calls the export needs. Bindings.BUCKET (leader) only declares head(); the R2 binding has these at run time. */
export interface ExportBucket {
  head(key: string): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream<Uint8Array>; size?: number } | null>;
  put(key: string, value: ReadableStream<Uint8Array> | string, options?: { sha256?: string; httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete?(key: string): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
declare const FixedLengthStream: (new (length: number) => TransformStream<Uint8Array, Uint8Array>) | undefined;

const { assetVersion: v, asset, campaign, campaignMember, decision, user, checkRun, checkResult, rulePack, release, allowedMark } = schema;

/** ISO 8601 UTC text of a timestamptz column. */
const iso = (col: unknown) => sql<string>`to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Reads `checksums.sha256` from an R2 object head (ADR-034). */
export function sha256OfHead(head: unknown): string | null {
  const buf = (head as { checksums?: { sha256?: ArrayBuffer } } | null)?.checksums?.sha256;
  if (!(buf instanceof ArrayBuffer)) return null;
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Allowed marks Check 01 relied on (gate 6), from the latest Check 01 result of each version:
 * `check_result.marks_relied_on` (migration 0006). A result written before that column (null) counts every
 * allowed mark given to Check 01: same campaign, the version's channel, added and valid when the result was
 * written (Release.md FR-REL-02; KEM, 2026-12-21; bug report item 6). A version with no Check 01 result
 * (N/A, or not scored) relies on none.
 */
async function marksReliedOn(db: Pick<Db, "select" | "selectDistinctOn">, versionIds: string[]): Promise<Map<string, CandidateRow["marks"]>> {
  const out = new Map<string, CandidateRow["marks"]>();
  if (versionIds.length === 0) return out;
  const latest = await db
    .selectDistinctOn([checkResult.versionId], {
      versionId: checkResult.versionId,
      relied: checkResult.marksReliedOn,
      at: iso(checkResult.createdAt),
      campaignId: asset.campaignId,
      channel: v.channel,
    })
    .from(checkResult)
    .innerJoin(v, eq(v.id, checkResult.versionId))
    .innerJoin(asset, eq(asset.id, v.assetId))
    .where(and(inArray(checkResult.versionId, versionIds), eq(checkResult.checkType, "logo")))
    .orderBy(checkResult.versionId, desc(checkResult.createdAt));

  const ids = [...new Set(latest.flatMap((r) => r.relied ?? []))];
  const legacyCampaigns = [...new Set(latest.filter((r) => r.relied === null).map((r) => r.campaignId))];
  if (ids.length === 0 && legacyCampaigns.length === 0) return out;
  const marks = await db
    .select({
      id: allowedMark.id,
      campaignId: allowedMark.campaignId,
      label: allowedMark.label,
      channels: allowedMark.channels,
      validFrom: iso(allowedMark.validFrom),
      validUntil: iso(allowedMark.validUntil),
      createdAt: iso(allowedMark.createdAt),
    })
    .from(allowedMark)
    .where(or(ids.length ? inArray(allowedMark.id, ids) : undefined, legacyCampaigns.length ? inArray(allowedMark.campaignId, legacyCampaigns) : undefined))
    .orderBy(allowedMark.label);

  for (const r of latest) {
    const at = Date.parse(r.at);
    const relied =
      r.relied !== null
        ? marks.filter((m) => r.relied!.includes(m.id))
        : marks.filter(
            (m) =>
              m.campaignId === r.campaignId &&
              r.channel !== null &&
              m.channels.includes(r.channel) &&
              Date.parse(m.createdAt) <= at &&
              Date.parse(m.validFrom) <= at &&
              Date.parse(m.validUntil) > at,
          );
    out.set(r.versionId, relied.map(({ label, validFrom, validUntil }) => ({ label, validFrom, validUntil })));
  }
  return out;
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
          .orderBy(checkRun.versionId, checkRun.checkType, desc(checkRun.round)),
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

    async campaignOfVersion(versionId) {
      if (!UUID.test(versionId)) return null;
      const r = await db.select({ campaignId: asset.campaignId }).from(v).innerJoin(asset, eq(asset.id, v.assetId)).where(eq(v.id, versionId));
      return r[0]?.campaignId ?? null;
    },

    async campaignRoles(campaignId, userId) {
      const r = await db
        .select({ role: campaignMember.role })
        .from(campaignMember)
        .where(and(eq(campaignMember.campaignId, campaignId), eq(campaignMember.userId, userId)));
      return r.map((x) => x.role);
    },

    transaction: (work) => db.transaction((tx) => work(releaseTx(tx))),

    async releases(session) {
      const adminCampaigns = db
        .select({ id: campaignMember.campaignId })
        .from(campaignMember)
        .where(and(eq(campaignMember.userId, session.userId), eq(campaignMember.role, "admin")));
      return db
        .select({
          id: release.id,
          displayId: release.displayId,
          versionId: release.versionId,
          versionNo: v.versionNo,
          assetId: asset.id,
          assetDisplayId: asset.displayId,
          assetName: asset.name,
          campaignId: campaign.id,
          campaignName: campaign.name,
          releasedByName: sql<string>`coalesce(${user.displayName}, 'Former member')`,
          releasedAt: iso(release.releasedAt),
        })
        .from(release)
        .innerJoin(v, eq(v.id, release.versionId))
        .innerJoin(asset, eq(asset.id, v.assetId))
        .innerJoin(campaign, eq(campaign.id, asset.campaignId))
        .leftJoin(user, eq(user.id, release.releasedBy))
        .where(session.orgRole === "org_admin" ? undefined : inArray(asset.campaignId, adminCampaigns))
        .orderBy(desc(release.releasedAt), desc(release.displayId));
    },

    async releaseById(releaseId) {
      if (!UUID.test(releaseId)) return null;
      const r = await db
        .select({ ...releaseColumns, campaignId: asset.campaignId, campaignOwnerId: campaign.ownerId, assetId: asset.id, originalName: v.originalName, mime: v.mime })
        .from(release)
        .innerJoin(v, eq(v.id, release.versionId))
        .innerJoin(asset, eq(asset.id, v.assetId))
        .innerJoin(campaign, eq(campaign.id, asset.campaignId))
        .where(eq(release.id, releaseId));
      const row = r[0];
      if (!row) return null;
      const { campaignId, campaignOwnerId, assetId, originalName, mime, ...rel } = row;
      return { release: rel as StoredRelease, campaignId, campaignOwnerId, assetId, originalName, mime };
    },

    async writeExport(objects) {
      const b = bucket as unknown as ExportBucket | undefined;
      if (!b) throw new Error("BUCKET is not bound");
      for (const o of objects) {
        const options: { sha256?: string; httpMetadata: { contentType: string } } = o.sha256 === undefined
          ? { httpMetadata: { contentType: o.contentType } }
          : { sha256: o.sha256, httpMetadata: { contentType: o.contentType } };
        if ("text" in o.body) {
          await b.put(o.key, o.body.text, options);
        } else {
          const source = await b.get(o.body.copyFrom);
          if (!source) throw new Error("The released file is missing from R2");
          if (typeof FixedLengthStream === "function" && typeof source.size === "number") {
            const fixed = new FixedLengthStream(source.size);
            const pumping = source.body.pipeTo(fixed.writable).catch(() => undefined);
            try {
              await b.put(o.key, fixed.readable, options);
              await pumping;
            } catch (error) {
              if (!source.body.locked) void source.body.cancel().catch(() => undefined);
              throw error;
            }
          } else {
            await b.put(o.key, source.body, options);
          }
        }
      }
    },

    async deleteExport(keys) {
      const b = bucket as unknown as ExportBucket | undefined;
      if (!b?.delete) return;
      await Promise.allSettled(keys.map((key) => b.delete!(key)));
    },

    async readExportObject(key) {
      const b = bucket as unknown as ExportBucket | undefined;
      if (!b) return null;
      return b.get(key);
    },

    async recordExport(ctx, input) {
      await db.transaction((tx) => recordEvent(tx, ctx, { ...input, outcome: "ok" }));
    },

    async recordRefusal(ctx, input) {
      await recordRefusal(db, ctx, input);
    },

    close,
  };
}

const releaseColumns = {
  id: release.id,
  displayId: release.displayId,
  versionId: release.versionId,
  approvalId: release.approvalId,
  packIds: release.packIds,
  sha256: release.sha256,
  releasedBy: release.releasedBy,
  releasedAt: iso(release.releasedAt),
  manifest: release.manifest,
  exportR2Key: release.exportR2Key,
};

/** The release transaction on Postgres. */
export function releaseTx(tx: DbTx): ReleaseTx {
  return {
    async existingRelease(versionId) {
      const r = await tx.select(releaseColumns).from(release).where(eq(release.versionId, versionId));
      return (r[0] as StoredRelease | undefined) ?? null;
    },

    async attempt(versionId, userId) {
      // Row locks on the version and its asset: gates are checked and the release written while
      // no other request can change them (ADR-032).
      const locked = await tx
        .select({
          version: { id: v.id, versionNo: v.versionNo, status: v.status, sha256: v.sha256, r2Key: v.r2Key, mime: v.mime, sizeBytes: v.sizeBytes, originalName: v.originalName, preparedBy: v.preparedBy },
          asset: { id: asset.id, displayId: asset.displayId, name: asset.name },
          campaign: { id: campaign.id, name: campaign.name, status: campaign.status, endsAt: iso(campaign.endsAt) },
        })
        .from(v)
        .innerJoin(asset, eq(asset.id, v.assetId))
        .innerJoin(campaign, eq(campaign.id, asset.campaignId))
        .where(eq(v.id, versionId))
        .for("update", { of: [v, asset] });
      const head = locked[0];
      if (!head) return null;

      const [latest, approvals, runs, results, decisions, releaser, marks] = await Promise.all([
        tx
          .select({ n: sql<number>`max(${v.versionNo})` })
          .from(v)
          .where(and(eq(v.assetId, head.asset.id), sql`${v.status} <> 'discarded'`)),
        tx
          .select({ id: decision.id, displayId: decision.displayId, actorId: decision.actorId, actorName: user.displayName })
          .from(decision)
          .innerJoin(user, eq(user.id, decision.actorId))
          .where(and(eq(decision.versionId, versionId), eq(decision.kind, "approve")))
          .orderBy(desc(decision.createdAt))
          .limit(1),
        tx
          .selectDistinctOn([checkRun.checkType], { checkType: checkRun.checkType, status: checkRun.status, packId: rulePack.id, code: rulePack.code, version: rulePack.version, packStatus: rulePack.status })
          .from(checkRun)
          .leftJoin(rulePack, eq(rulePack.id, checkRun.packId))
          .where(eq(checkRun.versionId, versionId))
          .orderBy(checkRun.checkType, desc(checkRun.round)),
        tx
          .selectDistinctOn([checkResult.checkType], { checkType: checkResult.checkType, band: checkResult.band, modelId: checkResult.modelId, promptVersion: checkResult.promptVersion, at: iso(checkResult.createdAt) })
          .from(checkResult)
          .where(eq(checkResult.versionId, versionId))
          .orderBy(checkResult.checkType, desc(checkResult.createdAt)),
        tx
          .select({ displayId: decision.displayId, kind: decision.kind, actorName: user.displayName, at: iso(decision.createdAt), checkType: decision.checkType, toBand: decision.toBand, comment: decision.comment })
          .from(decision)
          .innerJoin(user, eq(user.id, decision.actorId))
          .where(eq(decision.versionId, versionId))
          .orderBy(decision.createdAt),
        tx.select({ name: user.displayName }).from(user).where(eq(user.id, userId)),
        marksReliedOn(tx, [versionId]),
      ]);

      return {
        ...head,
        latestVersionNo: Number(latest[0]?.n ?? head.version.versionNo),
        approval: approvals[0] ?? null,
        packs: runs.flatMap((r) => (r.packId && r.code && r.packStatus ? [{ id: r.packId, ref: `${r.code}@${r.version}`, status: r.packStatus, checkType: r.checkType }] : [])),
        naChecks: runs.filter((r) => r.status === "na").map((r) => r.checkType),
        results,
        overrides: decisions.flatMap((d) => (d.kind === "override" && d.checkType && d.toBand ? [{ checkType: d.checkType, toBand: d.toBand, at: d.at }] : [])),
        decisions,
        marks: marks.get(versionId) ?? [],
        releaserName: releaser[0]?.name ?? "Unknown user",
      };
    },

    async nextDisplayId() {
      const r = await tx.execute(sql`select 'REL-' || lpad(nextval('release_display_seq')::text, 3, '0') as id`);
      return (r.rows[0] as { id: string }).id;
    },

    async insertRelease(row) {
      await tx.insert(release).values(row);
    },

    async markReleased(versionId) {
      await tx
        .update(v)
        .set({ status: "released", statusChangedAt: sql`now()` })
        .where(and(eq(v.id, versionId), eq(v.status, "approved")));
    },

    recordEvent: async (ctx, input) => void (await recordEvent(tx, ctx, input)),
    notifyReleased: ({ releaseId, displayId, versionId, versionRef, actorId, appOrigin }) =>
      notifyInTx(tx, appOrigin, {
        eventId: `release:${releaseId}`,
        kind: "version_released",
        versionId,
        actorId,
        title: "Version released",
        message: `${versionRef} was released (${displayId}).`,
      }),
  };
}

/** Opens a store for one request; the route closes it. */
export function openReleaseStore(env: Bindings | undefined): ReleaseStore {
  if (!env?.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = requestDb(env);
  return drizzleReleaseStore(db, env.BUCKET, close);
}
