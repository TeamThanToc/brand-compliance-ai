// Owner: M2 (Ownership.md). One provider upload per version, reused by its three checks, deleted when the version
// settles (FR-SCORE-02, ADR-033). Storage is behind `ProviderFileStore` so the queue consumer plugs in the
// `provider_file` table (packages/db) and tests use memory.
import type { VersionStatus } from "@bcai/contracts";
import { LlmError, type LlmProvider, type ProviderFile, type UploadInput } from "./provider.js";

/** A row of `provider_file` (Data.md §3.4); primary key (versionId, provider). */
export interface ProviderFileRow {
  versionId: string;
  provider: string;
  fileRef: string;
  fileUri: string;
  mimeType: string;
  uploadedAt: Date;
  expiresAt: Date | null;
  deletedAt: Date | null;
}

export interface ProviderFileStore {
  get(versionId: string, provider: string): Promise<ProviderFileRow | null>;
  /** Insert; on a primary-key conflict keep the existing row and return it. */
  insert(row: ProviderFileRow): Promise<ProviderFileRow>;
  /** Overwrite the row of (versionId, provider), used when the old handle expired or was deleted. */
  replace(row: ProviderFileRow): Promise<ProviderFileRow>;
  markDeleted(versionId: string, provider: string, at: Date): Promise<void>;
}

/** Statuses at which scoring is over and the provider copy is no longer needed (FR-SCORE-02). */
export const SETTLED_STATUSES: readonly VersionStatus[] = ["in_review", "scoring_failed"];

/** Treat a handle as gone a little before the provider's own expiry, so a call never races it. */
const EXPIRY_MARGIN_MS = 10 * 60_000;

export interface EnsureInput {
  versionId: string;
  provider: LlmProvider;
  store: ProviderFileStore;
  /** Opens the version's object in R2 as a stream; called only when an upload is needed. */
  /** `sha256` is the hash recorded at upload; the provider's own hash must match it (ADR-068). */
  openObject: () => Promise<Pick<UploadInput, "body" | "sizeBytes" | "mimeType"> & { sha256?: string }>;
  now?: () => Date;
}

const usable = (row: ProviderFileRow | null, now: Date): row is ProviderFileRow =>
  !!row && row.deletedAt === null && (row.expiresAt === null || row.expiresAt.getTime() - EXPIRY_MARGIN_MS > now.getTime());

const asFile = (row: ProviderFileRow): ProviderFile => ({ ref: row.fileRef, uri: row.fileUri, mimeType: row.mimeType, expiresAt: row.expiresAt });

/** Uploads within one process that are still running, so parallel checks of one version share one upload. */
const inFlight = new Map<string, Promise<ProviderFile>>();

/**
 * The version's file in the provider's store: the stored handle when it is still valid, otherwise one new upload.
 * An upload failure throws a transient `upload_failed` error and stores nothing, so the retry uploads again
 * before any check runs.
 */
export async function ensureProviderFile(input: EnsureInput): Promise<ProviderFile> {
  const now = (input.now ?? (() => new Date()))();
  const existing = await input.store.get(input.versionId, input.provider.name);
  if (usable(existing, now)) return asFile(existing);

  const key = `${input.provider.name}|${input.versionId}`;
  const running = inFlight.get(key);
  if (running) return running;

  const job = (async () => {
    const object = await input.openObject();
    const { sha256: recorded, ...upload } = object;
    const file = await input.provider.uploadFile({ ...upload, displayName: `version-${input.versionId}` });
    if (recorded && file.sha256 && file.sha256.toLowerCase() !== recorded.toLowerCase()) {
      // The stored bytes are not the file that was uploaded: never score them, and drop the provider copy.
      await input.provider.deleteFile(file.ref).catch(() => undefined);
      throw new LlmError("file_mismatch", "The stored file does not match the SHA-256 recorded at upload", { transient: false });
    }
    const row: ProviderFileRow = {
      versionId: input.versionId,
      provider: input.provider.name,
      fileRef: file.ref,
      fileUri: file.uri,
      mimeType: file.mimeType,
      uploadedAt: now,
      expiresAt: file.expiresAt,
      deletedAt: null,
    };
    const saved = existing ? await input.store.replace(row) : await input.store.insert(row);
    if (saved.fileRef !== file.ref) {
      // Another worker stored its handle first: use theirs and drop our copy.
      await input.provider.deleteFile(file.ref).catch(() => undefined);
    }
    return asFile(saved);
  })();
  inFlight.set(key, job);
  try {
    return await job;
  } finally {
    inFlight.delete(key);
  }
}

export interface ReleaseInput {
  versionId: string;
  versionStatus: VersionStatus;
  provider: LlmProvider;
  store: ProviderFileStore;
  now?: () => Date;
}

/**
 * Deletes the provider copy once the version has settled and records `deleted_at`. Returns true when a delete
 * was made; false when the version is not settled or the file is already gone (duplicate deliveries are harmless).
 */
export async function releaseProviderFile(input: ReleaseInput): Promise<boolean> {
  if (!SETTLED_STATUSES.includes(input.versionStatus)) return false;
  const row = await input.store.get(input.versionId, input.provider.name);
  if (!row || row.deletedAt !== null) return false;
  await input.provider.deleteFile(row.fileRef);
  await input.store.markDeleted(input.versionId, input.provider.name, (input.now ?? (() => new Date()))());
  return true;
}
