import { schema, type Db } from "@bcai/db";
import type { LlmProvider } from "@bcai/llm";
import { describe, expect, it, vi } from "vitest";
import { createPgPacingStore } from "./pacing-store.js";
import { createPgScoringStore, type ScoringBucket } from "./store.js";

function fakePacingDb(initialCalls = 0) {
  let calls = initialCalls;
  let tokensIn = 0;
  let tokensOut = 0;
  let failures = 0;
  let coordRow: { id: string; value: string } | null = null;

  const tx = {
    execute: async () => ({ rows: [] }),
    select: () => ({
      from(table: unknown) {
        const result = Promise.resolve(
          table === schema.aiUsageDay
            ? [{ calls }]
            : (coordRow ? [coordRow] : []),
        );
        const q = { where: () => q, limit: () => q, then: result.then.bind(result) };
        return q;
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Record<string, unknown>) => {
        if (table === schema.verification) {
          coordRow = { id: String(vals.id), value: String(vals.value) };
          return Promise.resolve();
        }
        return {
          onConflictDoUpdate: async () => {
            calls += Number(vals.calls ?? 0);
            tokensIn += Number(vals.inputTokens ?? 0);
            tokensOut += Number(vals.outputTokens ?? 0);
            failures += Number(vals.failures ?? 0);
          },
        };
      },
    }),
    update: () => ({
      set: (vals: { value: string }) => ({
        where: async () => {
          if (coordRow) coordRow.value = vals.value;
        },
      }),
    }),
  };

  const db = {
    select: tx.select,
    transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as Db;

  return { db, stats: () => ({ calls, tokensIn, tokensOut, failures }) };
}

describe("Postgres pacing store and allowed marks", () => {
  it("AC-SCORE-11.1 refuses acquire when dailyCap is reached and counts tokens on release", async () => {
    const { db, stats } = fakePacingDb(5);
    const store = createPgPacingStore(db, 60_000);
    const t0 = new Date("2026-12-07T10:00:00.000Z");

    expect(await store.acquire({ provider: "gemini", day: "2026-12-07", now: t0, dailyCap: 6, maxConcurrent: 2, minIntervalMs: 0 })).toEqual({ ok: true });
    expect(await store.acquire({ provider: "gemini", day: "2026-12-07", now: t0, dailyCap: 6, maxConcurrent: 2, minIntervalMs: 0 })).toEqual({ ok: false, reason: "cap" });
    await store.release({ provider: "gemini", day: "2026-12-07", now: t0, inputTokens: 200, outputTokens: 50, failed: true, rateLimited: false, pauseMs: 60_000 });
    expect(stats()).toEqual({ calls: 6, tokensIn: 200, tokensOut: 50, failures: 1 });
  });

  it("AC-SCORE-11.2 enforces concurrency limit and expires abandoned slots after slotTtlMs", async () => {
    const { db } = fakePacingDb(0);
    const store = createPgPacingStore(db, 1_000);
    const t0 = new Date("2026-12-07T10:00:00.000Z");
    expect(await store.acquire({ provider: "gemini", day: "2026-12-07", now: t0, dailyCap: 150, maxConcurrent: 1, minIntervalMs: 0 })).toEqual({ ok: true });
    expect(await store.acquire({ provider: "gemini", day: "2026-12-07", now: t0, dailyCap: 150, maxConcurrent: 1, minIntervalMs: 0 })).toMatchObject({ ok: false, reason: "busy" });
    const later = new Date(t0.getTime() + 1_500);
    expect(await store.acquire({ provider: "gemini", day: "2026-12-07", now: later, dailyCap: 150, maxConcurrent: 1, minIntervalMs: 0 })).toEqual({ ok: true });
  });

  it("AC-SCORE-03.1 allowedMarks uploads valid channel marks to provider and cleans them up after scoring", async () => {
    const markRow = {
      id: "mark-1", campaignId: "cmp-1", label: "PartnerPay", ownerName: "Partner", r2Key: "marks/cmp-1/m1.png",
      sha256: "a".repeat(64), originalName: "m1.png", mime: "image/png", channels: ["social"],
      validFrom: "2026-01-01T00:00:00Z", validUntil: "2027-01-01T00:00:00Z", permissionRef: "P-1", addedBy: "u-1", createdAt: "2026-01-01T00:00:00Z",
    };
    const db = {
      select: () => ({
        from(table: unknown) {
          const result = Promise.resolve(
            table === schema.assetVersion
              ? [{ campaignId: "cmp-1", channel: "social" }]
              : [markRow],
          );
          const q = { innerJoin: () => q, where: () => q, then: result.then.bind(result) };
          return q;
        },
      }),
    } as unknown as Db;
    const bucket: ScoringBucket = {
      get: async (key) => (key === markRow.r2Key ? { body: new Response(new Uint8Array([1, 2, 3])).body!, size: 3 } : null),
      put: async () => undefined,
    };
    const uploadFile = vi.fn(async () => ({ ref: "files/mark1", uri: "https://provider.example/files/mark1", mimeType: "image/png", expiresAt: null }));
    const deleteFile = vi.fn(async () => undefined);
    const provider = { name: "gemini", modelId: "m", uploadFile, deleteFile, generate: vi.fn() } as unknown as LlmProvider;

    const store = createPgScoringStore({ db, bucket, actor: { userId: null, roles: ["system"] }, requestId: "req-1", provider, now: () => new Date("2026-12-07T10:00:00Z") });
    const marks = await store.allowedMarks("ver-1");
    expect(marks).toEqual([{ id: "mark-1", label: "PartnerPay", fileUri: "https://provider.example/files/mark1", mimeType: "image/png" }]);
    expect(uploadFile).toHaveBeenCalledOnce();
    await store.cleanupMarkFiles();
    expect(deleteFile).toHaveBeenCalledWith("files/mark1");
  });
});
