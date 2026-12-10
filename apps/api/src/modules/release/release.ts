// Owner: M4 (Ownership.md). Releasing a version (FR-REL-02 … 06): gates re-checked under row locks,
// the manifest, the export package and the history, all or nothing.
import { uuidv7 } from "@bcai/db";
import type { ReleaseExportFiles, ReleaseRecord } from "@bcai/contracts";
import { ApiFailure } from "../../errors.js";
import type { AuditContext } from "../history/record.js";
import type { ReleaseAttempt, ReleaseStore, StoredRelease } from "./store.js";
// apps/api does not depend on @bcai/domain yet (see modules/history/record.ts).
import {
  buildManifest,
  evaluateReleaseGates,
  exportFiles,
  provisionalFinalBands,
  refusalOf,
  renderSummaryHtml,
  type ExportFile,
  type ReleaseRefusal,
} from "../../../../../packages/domain/src/release/index.js";

/** Short-lived download links for the export files (Cybersecurity T9). */
export interface ExportLinks {
  url(file: ExportFile, releaseId: string, userId: string): Promise<string>;
}

/**
 * STUB until M1's signed file links (FR-ASSET-06, `/api/files/:token`, #9) merge: the link names
 * the file but downloads nothing. The release routes stay behind `release.enabled` until then.
 */
export const pendingExportLinks: ExportLinks = {
  url: async (file, releaseId) => `pending://signed-link/${releaseId}/${encodeURIComponent(file.fileName)}`,
};

export async function exportLinksOf(
  links: ExportLinks,
  release: Pick<StoredRelease, "id" | "displayId">,
  originalName: string,
  mime: string,
  userId: string,
): Promise<ReleaseExportFiles> {
  const files = exportFiles(release.id, release.displayId, originalName, mime);
  const [asset, manifest, summary] = await Promise.all([files.asset, files.manifest, files.summary].map((f) => links.url(f, release.id, userId)));
  return {
    releasedAssetFileName: files.asset.fileName,
    releasedAssetUrl: asset!,
    manifestJsonFileName: files.manifest.fileName,
    manifestJsonUrl: manifest!,
    htmlSummaryFileName: files.summary.fileName,
    htmlSummaryUrl: summary!,
  };
}

export function toReleaseRecord(r: StoredRelease, exportFilesOut: ReleaseExportFiles): ReleaseRecord {
  return {
    id: r.id,
    displayId: r.displayId,
    versionId: r.versionId,
    approvalId: r.approvalId,
    packIds: r.packIds,
    sha256: r.sha256,
    releasedBy: r.releasedBy,
    releasedAt: r.releasedAt,
    manifest: r.manifest,
    exportFiles: exportFilesOut,
  };
}

/** Thrown inside the transaction so it rolls back; recorded and answered outside it. */
class RefusedRelease extends Error {
  constructor(
    readonly refusal: ReleaseRefusal,
    readonly attempt: ReleaseAttempt,
    readonly singleMessage: string | null,
  ) {
    super(refusal.reason);
  }
}

export interface ReleaseInput {
  store: ReleaseStore;
  links: ExportLinks;
  ctx: AuditContext;
  userId: string;
  versionId: string;
  now: Date;
  appOrigin?: string;
  onEmailIds?: (ids: string[]) => void;
}

/**
 * Releases the version, or refuses it. Inside one transaction, with the version and asset locked:
 * an existing release is returned as is (repeat or concurrent request); otherwise every gate is
 * re-checked, then the export is written to R2, the release row inserted, the version marked
 * `released` and the history row written. A refusal rolls everything back, then writes a
 * `RELEASE_BLOCKED` row (blocked, or denied for separation of duties) and answers its code.
 * @throws ApiFailure NOT_FOUND, GATE_BLOCKED or SEPARATION_OF_DUTIES.
 */
export async function releaseVersion({ store, links, ctx, userId, versionId, now, appOrigin, onEmailIds }: ReleaseInput): Promise<ReleaseRecord> {
  let created: { release: StoredRelease; originalName: string; mime: string };
  try {
    created = await store.transaction(async (tx) => {
      const a = await tx.attempt(versionId, userId);
      if (!a) throw new ApiFailure("NOT_FOUND");
      const existing = await tx.existingRelease(versionId);
      if (existing) return { release: existing, originalName: a.version.originalName, mime: a.version.mime };

      const gates = evaluateReleaseGates(
        {
          version: a.version,
          latestVersionNo: a.latestVersionNo,
          storedSha256: await store.storedSha256(a.version.r2Key),
          campaign: a.campaign,
          packs: a.packs,
          marks: a.marks,
          approverId: a.approval?.actorId ?? null,
          releaser: { userId, isCampaignAdmin: ctx.actor.roles.includes("admin") },
        },
        now,
      );
      const refusal = refusalOf(gates);
      if (refusal) {
        const failing = gates.filter((g) => !g.passed);
        throw new RefusedRelease(refusal, a, failing.length === 1 ? failing[0]!.failureMessage : null);
      }
      // Approved without an approval decision: the data is inconsistent; release nothing.
      if (!a.approval) throw new ApiFailure("INVALID_TRANSITION");

      const releaseId = uuidv7();
      const displayId = await tx.nextDisplayId();
      const releasedAt = now.toISOString();
      const manifest = buildManifest({
        releaseId,
        displayId,
        campaign: a.campaign,
        asset: a.asset,
        version: a.version,
        approval: { id: a.approval.id, displayId: a.approval.displayId, checkerName: a.approval.actorName },
        packsPerCheck: Object.fromEntries(a.packs.map((p) => [p.checkType, p.ref])),
        modelsAndPrompts: a.results.map((r) => ({ checkType: r.checkType, modelId: r.modelId, promptVersion: r.promptVersion })),
        // TODO(#8): M2's effective-band rule (FR-SCORE-07) replaces this stub.
        finalBands: provisionalFinalBands({ results: a.results, overrides: a.overrides, naChecks: a.naChecks }),
        releasedBy: { id: userId, name: a.releaserName },
        releasedAt,
      });

      // The export first: if R2 refuses a file (wrong hash, outage), nothing is released (FR-REL-05).
      const files = exportFiles(releaseId, displayId, a.version.originalName, a.version.mime);
      const exportKeys = [files.asset.key, files.manifest.key, files.summary.key];
      await store.writeExport([
        { key: files.asset.key, contentType: files.asset.contentType, body: { copyFrom: a.version.r2Key }, sha256: a.version.sha256 },
        { key: files.manifest.key, contentType: files.manifest.contentType, body: { text: JSON.stringify(manifest, null, 2) } },
        { key: files.summary.key, contentType: files.summary.contentType, body: { text: renderSummaryHtml(manifest, a.decisions) } },
      ]);

      try {
        const row: StoredRelease = {
          id: releaseId,
          displayId,
          versionId,
          approvalId: a.approval.id,
          packIds: [...new Set(a.packs.map((p) => p.id))],
          sha256: a.version.sha256,
          releasedBy: userId,
          releasedAt,
          manifest,
          exportR2Key: `exports/${releaseId}/`,
        };
        await tx.insertRelease(row);
        await tx.markReleased(versionId);
        await tx.recordEvent(ctx, {
          action: "VERSION_RELEASED",
          campaignId: a.campaign.id,
          assetId: a.asset.id,
          versionId,
          fileSha256: a.version.sha256,
          releaseId,
          packRef: [...new Set(a.packs.map((p) => p.ref))].join(", ") || null,
          detail: { displayId },
        });
        const emailIds = await tx.notifyReleased?.({
          releaseId,
          displayId,
          versionId,
          versionRef: `${a.asset.displayId} v${a.version.versionNo}`,
          actorId: userId,
          appOrigin: appOrigin ?? "https://app.local",
        });
        if (emailIds?.length) onEmailIds?.(emailIds);
        return { release: row, originalName: a.version.originalName, mime: a.version.mime };
      } catch (err) {
        await store.deleteExport?.(exportKeys).catch(() => undefined);
        throw err;
      }
    });
  } catch (err) {
    if (!(err instanceof RefusedRelease)) throw err;
    const { refusal, attempt: a } = err;
    await store.recordRefusal(ctx, {
      action: "RELEASE_BLOCKED",
      outcome: refusal.outcome,
      reason: refusal.reason,
      campaignId: a.campaign.id,
      assetId: a.asset.id,
      versionId: a.version.id,
      fileSha256: a.version.sha256,
      detail: { failingGates: refusal.failingGates, errorCode: refusal.code },
    });
    throw new ApiFailure(refusal.code, err.singleMessage ?? undefined);
  }

  return toReleaseRecord(created.release, await exportLinksOf(links, created.release, created.originalName, created.mime, userId));
}
