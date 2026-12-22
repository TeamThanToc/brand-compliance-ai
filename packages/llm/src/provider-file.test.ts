// Owner: M2 (Ownership.md). Send the version's file to the provider once and delete it when the version settles
// (FR-SCORE-02, ADR-033). Runs against a recording fake provider and an in-memory `provider_file` store; the
// database-backed version of these cases comes with the queue consumer (issue #12).
import { describe, expect, it } from "vitest";
import type { VersionStatus } from "@bcai/contracts";
import { LlmError, type GenerateRequest, type GenerateResult, type LlmProvider, type ProviderFile, type UploadInput } from "./provider.js";
import { ensureProviderFile, releaseProviderFile, type ProviderFileRow, type ProviderFileStore } from "./provider-file.js";

const VERSION = "0192f0a0-0000-7000-8000-000000000001";
const NOW = new Date("2026-12-07T10:00:00.000Z");

function fakeProvider(opts: { failUploads?: number; sha256?: string } = {}) {
  const uploads: UploadInput[] = [];
  const deletes: string[] = [];
  const calls: GenerateRequest[] = [];
  let failures = opts.failUploads ?? 0;
  const provider: LlmProvider = {
    name: "fake",
    modelId: "fake-model-1",
    async uploadFile(input) {
      uploads.push(input);
      if (failures > 0) {
        failures--;
        throw new LlmError("upload_failed", "upload failed", { transient: true });
      }
      return {
        ref: `files/f${uploads.length}`,
        uri: `https://provider.example.com/files/f${uploads.length}`,
        mimeType: input.mimeType,
        expiresAt: new Date(NOW.getTime() + 48 * 3_600_000),
        ...(opts.sha256 ? { sha256: opts.sha256 } : {}),
      } satisfies ProviderFile;
    },
    async deleteFile(ref) {
      deletes.push(ref);
    },
    async generate(req): Promise<GenerateResult> {
      calls.push(req);
      return { text: "{}", json: {}, modelId: "fake-model-1", usage: { inputTokens: 1, outputTokens: 1 }, finishReason: "STOP" };
    },
  };
  return { provider, uploads, deletes, calls };
}

function memoryStore() {
  const rows = new Map<string, ProviderFileRow>();
  const key = (v: string, p: string) => `${v}|${p}`;
  const store: ProviderFileStore = {
    async get(versionId, provider) {
      return rows.get(key(versionId, provider)) ?? null;
    },
    async insert(row) {
      // Mirrors the table's primary key (version_id, provider): on conflict keep the first row.
      const k = key(row.versionId, row.provider);
      if (!rows.has(k)) rows.set(k, row);
      return rows.get(k)!;
    },
    async replace(row) {
      rows.set(key(row.versionId, row.provider), row);
      return row;
    },
    async markDeleted(versionId, provider, at) {
      const row = rows.get(key(versionId, provider));
      if (row) rows.set(key(versionId, provider), { ...row, deletedAt: at });
    },
  };
  return { store, rows };
}

const openObject = async () => ({
  body: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
  sizeBytes: 4,
  mimeType: "application/pdf",
});

describe("send the file to the model once", () => {
  it("AC-SCORE-02.1 three applicable checks: exactly one provider upload and all three calls reference the same handle", async () => {
    const { provider, uploads, calls } = fakeProvider();
    const { store, rows } = memoryStore();

    // Each check asks for the file, as the consumer does before its call.
    for (const check of ["logo", "brand", "mas"] as const) {
      const file = await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });
      await provider.generate({
        system: `check ${check}`,
        parts: [{ kind: "file", uri: file.uri, mimeType: file.mimeType }],
        responseSchema: { type: "object" },
      });
    }

    expect(uploads).toHaveLength(1);
    expect(calls).toHaveLength(3);
    const uris = calls.map((c) => c.parts.find((p) => p.kind === "file")).map((p) => (p?.kind === "file" ? p.uri : null));
    expect(new Set(uris).size).toBe(1);
    expect(uris[0]).toBe("https://provider.example.com/files/f1");

    const row = rows.get(`${VERSION}|fake`)!;
    expect(row.fileRef).toBe("files/f1");
    expect(row.deletedAt).toBeNull();
  });

  it("AC-SCORE-02.1 three checks asking at the same time still cause one upload", async () => {
    const { provider, uploads } = fakeProvider();
    const { store } = memoryStore();
    const files = await Promise.all(
      [1, 2, 3].map(() => ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW })),
    );
    expect(uploads).toHaveLength(1);
    expect(new Set(files.map((f) => f.uri)).size).toBe(1);
  });

  it("AC-SCORE-02.1 an upload failure is transient and leaves no handle, so the retry uploads again before any check runs", async () => {
    const { provider, uploads } = fakeProvider({ failUploads: 1 });
    const { store, rows } = memoryStore();
    const first = ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });
    await expect(first).rejects.toMatchObject({ code: "upload_failed", transient: true });
    expect(rows.size).toBe(0);

    const file = await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });
    expect(uploads).toHaveLength(2);
    expect(file.ref).toBe("files/f2");
  });

  it("AC-SCORE-02.3 a stored file whose bytes do not match the recorded SHA-256 is refused and the provider copy deleted", async () => {
    const { provider, deletes } = fakeProvider({ sha256: "b".repeat(64) });
    const { store, rows } = memoryStore();
    const declared = async () => ({ ...(await openObject()), sha256: "a".repeat(64) });
    await expect(ensureProviderFile({ versionId: VERSION, provider, store, openObject: declared, now: () => NOW }))
      .rejects.toMatchObject({ code: "file_mismatch", transient: false });
    expect(deletes).toEqual(["files/f1"]);
    expect(rows.size).toBe(0);
  });

  it("AC-SCORE-02.3 a matching SHA-256, in any letter case, keeps the handle", async () => {
    const { provider, deletes } = fakeProvider({ sha256: "a".repeat(64) });
    const { store, rows } = memoryStore();
    const declared = async () => ({ ...(await openObject()), sha256: "A".repeat(64) });
    const file = await ensureProviderFile({ versionId: VERSION, provider, store, openObject: declared, now: () => NOW });
    expect(file.ref).toBe("files/f1");
    expect(deletes).toEqual([]);
    expect(rows.size).toBe(1);
  });

  it("AC-SCORE-02.1 an expired or deleted handle is replaced by a new upload", async () => {
    const { provider, uploads } = fakeProvider();
    const { store, rows } = memoryStore();
    await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });
    const later = new Date(NOW.getTime() + 49 * 3_600_000);
    const file = await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => later });
    expect(uploads).toHaveLength(2);
    expect(file.ref).toBe("files/f2");
    expect(rows.get(`${VERSION}|fake`)!.fileRef).toBe("files/f2");
  });
});

describe("delete the provider file when the version settles", () => {
  it("AC-SCORE-02.2 a version that reached in_review: the provider delete call is made and provider_file.deleted_at is set", async () => {
    const { provider, deletes } = fakeProvider();
    const { store, rows } = memoryStore();
    await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });

    const done = new Date(NOW.getTime() + 60_000);
    const released = await releaseProviderFile({ versionId: VERSION, versionStatus: "in_review", provider, store, now: () => done });

    expect(released).toBe(true);
    expect(deletes).toEqual(["files/f1"]);
    expect(rows.get(`${VERSION}|fake`)!.deletedAt).toEqual(done);
  });

  it("AC-SCORE-02.2 scoring_failed also settles the version and deletes the file", async () => {
    const { provider, deletes } = fakeProvider();
    const { store } = memoryStore();
    await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });
    expect(await releaseProviderFile({ versionId: VERSION, versionStatus: "scoring_failed", provider, store, now: () => NOW })).toBe(true);
    expect(deletes).toEqual(["files/f1"]);
  });

  it("AC-SCORE-02.2 a version still scoring keeps its file", async () => {
    const { provider, deletes } = fakeProvider();
    const { store, rows } = memoryStore();
    await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });
    for (const status of ["draft", "scoring"] as VersionStatus[]) {
      expect(await releaseProviderFile({ versionId: VERSION, versionStatus: status, provider, store, now: () => NOW })).toBe(false);
    }
    expect(deletes).toEqual([]);
    expect(rows.get(`${VERSION}|fake`)!.deletedAt).toBeNull();
  });

  it("AC-SCORE-02.2 releasing twice deletes once (duplicate queue delivery)", async () => {
    const { provider, deletes } = fakeProvider();
    const { store } = memoryStore();
    await ensureProviderFile({ versionId: VERSION, provider, store, openObject, now: () => NOW });
    await releaseProviderFile({ versionId: VERSION, versionStatus: "in_review", provider, store, now: () => NOW });
    expect(await releaseProviderFile({ versionId: VERSION, versionStatus: "in_review", provider, store, now: () => NOW })).toBe(false);
    expect(deletes).toEqual(["files/f1"]);
  });
});
