// Owner: M2 (Ownership.md). Retries, watchdog, sweep, Retry by a person, pacing and the daily cap
// (FR-SCORE-08 … 11) against the in-memory store, a scripted provider and a fake clock and queue.
import { describe, expect, it } from "vitest";
import type { CheckType } from "@bcai/contracts";
import { LlmError } from "../provider.js";
import { createMemoryStore, type MemoryStore } from "./memory-store.js";
import { enqueueScoring, handleScoringMessage, handleWatchdog, retryScoring, runSweep, type ScoringMessage, type ScoringQueue } from "./consumer.js";
import { QUOTA_MESSAGE, createLimiter, createMemoryPacingStore } from "./pacing.js";
import { checkOf, cleanOutput, pendingRuns, sampleVersion, scriptedProvider, type Script } from "./testing.js";

const T0 = new Date("2026-12-07T10:00:00.000Z").getTime();

function clock(start = T0) {
  let t = start;
  return { now: () => new Date(t), advance: (ms: number) => (t += ms), get t() { return t; } };
}

function fakeQueue() {
  const sent: { message: ScoringMessage; delaySeconds: number }[] = [];
  const queue: ScoringQueue = { async send(message, opts) { sent.push({ message, delaySeconds: opts?.delaySeconds ?? 0 }); } };
  return { queue, sent };
}

function oneVersion(checks: CheckType[] = ["logo", "brand", "mas"], id = "v-1") {
  const store = createMemoryStore({ versions: [sampleVersion(id)], runs: pendingRuns(id, checks) });
  return store;
}

/** Delivers one score message until it is acked, advancing the clock by each retry delay, like the queue does. */
async function deliver(store: MemoryStore, script: Script, c = clock(), random = () => 0.5) {
  const { provider, log } = scriptedProvider(script);
  const delays: number[] = [];
  for (let i = 0; i < 10; i++) {
    const out = await handleScoringMessage({ kind: "score", versionId: "v-1" }, { store, provider, now: c.now, random });
    if (out.ack) break;
    delays.push(out.retryDelaySeconds);
    c.advance(out.retryDelaySeconds * 1000);
  }
  return { log, delays };
}

const timeout = () => new LlmError("timeout", "Gemini call exceeded 90000 ms", { transient: true });

describe("retries", () => {
  it("AC-SCORE-08.1 the provider times out twice and then answers: the run succeeds on attempt 3 with one result", async () => {
    const store = oneVersion(["brand"]);
    const { log, delays } = await deliver(store, (_req, call) => (call <= 2 ? timeout() : cleanOutput()));
    const [run] = await store.listRuns("v-1");
    expect(run).toMatchObject({ status: "succeeded", attempts: 3 });
    expect(store.resultsFor("v-1")).toHaveLength(1);
    expect(log.calls).toHaveLength(3);
    expect(delays).toEqual([10, 40]); // about 10 s then 40 s (jitter at its midpoint here)
    expect(store.state.versions.get("v-1")!.status).toBe("in_review");
  });

  it("AC-SCORE-08.2 the provider returns 5xx on all five attempts: the run is failed, the version scoring_failed, and no score is stored", async () => {
    const store = oneVersion(["logo", "brand"]);
    const { log } = await deliver(store, (req) => (checkOf(req) === "brand" ? new LlmError("provider_error", "HTTP 503", { transient: true, status: 503 }) : cleanOutput()));
    const brand = (await store.listRuns("v-1")).find((r) => r.checkType === "brand")!;
    expect(brand).toMatchObject({ status: "failed", errorCode: "provider_error", attempts: 5 });
    expect(store.resultsFor("v-1").map((r) => r.checkType)).toEqual(["logo"]);
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
    expect(log.calls.filter((r) => checkOf(r) === "brand")).toHaveLength(5);
  });

  it("AC-SCORE-08.5 the provider is busy four times and then answers: the run succeeds on attempt 5", async () => {
    const store = oneVersion(["brand"]);
    const { delays } = await deliver(store, (_req, call) => (call <= 4 ? new LlmError("provider_error", "HTTP 503", { transient: true, status: 503 }) : cleanOutput()));
    expect((await store.listRuns("v-1"))[0]).toMatchObject({ status: "succeeded", attempts: 5 });
    expect(delays).toEqual([10, 40, 80, 120]);
    expect(store.state.versions.get("v-1")!.status).toBe("in_review");
  });

  it("AC-SCORE-08.3 a 429 with a retry hint of 20 s: the next attempt is not before 20 s", async () => {
    const store = oneVersion(["mas"]);
    const c = clock();
    const callTimes: number[] = [];
    await deliver(
      store,
      (_req, call) => {
        callTimes.push(c.t);
        return call === 1 ? new LlmError("rate_limited", "quota", { transient: true, retryAfterMs: 20_000, status: 429 }) : cleanOutput();
      },
      c,
      () => 0, // the shortest jitter, to show the hint still wins
    );
    expect(callTimes).toHaveLength(2);
    expect(callTimes[1]! - callTimes[0]!).toBeGreaterThanOrEqual(20_000);
  });

  it("AC-SCORE-08.4 a safety block fails the run at once with blocked and is not retried", async () => {
    const store = oneVersion(["brand"]);
    const { log, delays } = await deliver(store, () => new LlmError("blocked", "Gemini refused to answer (SAFETY)", { transient: false }));
    expect((await store.listRuns("v-1"))[0]).toMatchObject({ status: "failed", errorCode: "blocked", attempts: 1 });
    expect(log.calls).toHaveLength(1);
    expect(delays).toEqual([]);
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
  });
});

describe("never stuck in scoring", () => {
  it("AC-SCORE-09.1 a run that hangs: 10 minutes after Submit the version is scoring_failed with error timeout", async () => {
    const store = oneVersion(["logo", "brand"]);
    const c = clock();
    const { queue, sent } = fakeQueue();
    await enqueueScoring("v-1", queue);
    expect(sent[1]).toEqual({ message: { kind: "watchdog", versionId: "v-1" }, delaySeconds: 600 });

    // Check 01 finishes; Check 02's worker dies holding its lease.
    const runs = await store.listRuns("v-1");
    await store.takeLease(runs[1]!.id, c.now(), 150_000);
    const { provider } = scriptedProvider();
    await handleScoringMessage({ kind: "score", versionId: "v-1" }, { store, provider, now: c.now });
    expect(store.state.versions.get("v-1")!.status).toBe("scoring");

    c.advance(10 * 60_000);
    expect(await handleWatchdog("v-1", { store, provider, now: c.now })).toBe("timed_out");
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
    expect((await store.listRuns("v-1")).find((r) => r.checkType === "brand")).toMatchObject({ status: "failed", errorCode: "timeout" });
  });

  it("AC-SCORE-09.1 a watchdog from an earlier round does not cut a Retry short", async () => {
    const store = oneVersion(["brand"]);
    const c = clock();
    store.setVersionStatus("v-1", "scoring", new Date(c.t + 9 * 60_000)); // Retry pressed at +9 min
    c.advance(10 * 60_000);
    const { provider } = scriptedProvider();
    expect(await handleWatchdog("v-1", { store, provider, now: c.now })).toBe("ignored");
    expect(store.state.versions.get("v-1")!.status).toBe("scoring");
  });

  it("AC-SCORE-09.2 a pending run whose message was lost: the hourly sweep sends the work again and the run completes", async () => {
    const store = oneVersion(["mas"]);
    const c = clock();
    c.advance(5 * 60_000);
    const { queue, sent } = fakeQueue();
    const { provider } = scriptedProvider();
    const swept = await runSweep({ store, provider, queue, now: c.now });
    expect(swept.resent).toEqual(["v-1"]);
    expect(sent).toEqual([{ message: { kind: "score", versionId: "v-1" }, delaySeconds: 0 }]);

    await handleScoringMessage(sent[0]!.message, { store, provider, now: c.now });
    expect((await store.listRuns("v-1"))[0]!.status).toBe("succeeded");
    expect(store.state.versions.get("v-1")!.status).toBe("in_review");
  });

  it("AC-SCORE-09.2 the sweep also applies the watchdog rule to a version scoring for more than 10 minutes", async () => {
    const store = oneVersion(["mas"]);
    const c = clock();
    c.advance(61 * 60_000);
    const { queue, sent } = fakeQueue();
    const { provider } = scriptedProvider();
    expect(await runSweep({ store, provider, queue, now: c.now })).toEqual({ resent: [], timedOut: ["v-1"] });
    expect(sent).toEqual([]);
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
  });

  it("AC-SCORE-09.3 no versions in scoring: a day of scheduled events queries the database at most once per hour", async () => {
    const store = createMemoryStore({ versions: [sampleVersion("v-9", { status: "in_review" })] });
    const c = clock();
    const { queue, sent } = fakeQueue();
    const { provider, log } = scriptedProvider();
    for (let hour = 0; hour < 24; hour++) {
      await runSweep({ store, provider, queue, now: c.now });
      c.advance(3_600_000);
    }
    expect(store.state.queries).toBe(24);
    expect(sent).toEqual([]);
    expect(log.calls).toEqual([]);
  });
});

describe("Retry by a person", () => {
  async function failedBrand() {
    const store = oneVersion();
    await deliver(store, (req) => (checkOf(req) === "brand" ? new LlmError("blocked", "blocked", { transient: false }) : cleanOutput()));
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
    return store;
  }

  it("AC-SCORE-10.1 Check 02 failed and Checks 01 and 03 succeeded: only Check 02 gets a new run in round 2 and the version returns to scoring", async () => {
    const store = await failedBrand();
    const { queue, sent } = fakeQueue();
    const out = await retryScoring({ versionId: "v-1", allowed: true }, { store, queue, now: () => new Date(T0 + 60_000) });
    expect(out).toEqual({ ok: true, round: 2, checks: ["brand"] });
    expect(store.state.versions.get("v-1")!.status).toBe("scoring");

    const all = [...store.state.runs.values()].filter((r) => r.versionId === "v-1");
    expect(all.filter((r) => r.round === 2).map((r) => [r.checkType, r.status])).toEqual([["brand", "pending"]]);
    // The failed round stays in history; succeeded results are kept.
    expect(all.find((r) => r.round === 1 && r.checkType === "brand")!.status).toBe("failed");
    expect(store.resultsFor("v-1").map((r) => r.checkType).sort()).toEqual(["logo", "mas"]);
    expect(sent.map((s) => s.message.kind)).toEqual(["score", "watchdog"]);

    // The new round scores and the version reaches in_review.
    const { provider } = scriptedProvider();
    await handleScoringMessage(sent[0]!.message, { store, provider, now: () => new Date(T0 + 120_000) });
    expect(store.state.versions.get("v-1")!.status).toBe("in_review");
  });

  it("AC-SCORE-10.2 a scoring_failed v2 while v3 exists: Retry on v2 is refused with INVALID_TRANSITION", async () => {
    const store = await failedBrand();
    store.state.supersededVersions.add("v-1");
    const { queue, sent } = fakeQueue();
    expect(await retryScoring({ versionId: "v-1", allowed: true }, { store, queue })).toEqual({ ok: false, code: "INVALID_TRANSITION" });
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
    expect(sent).toEqual([]);
  });

  it("someone who is neither the preparer nor a campaign Admin is refused", async () => {
    const store = await failedBrand();
    const { queue } = fakeQueue();
    expect(await retryScoring({ versionId: "v-1", allowed: false }, { store, queue })).toEqual({ ok: false, code: "FORBIDDEN" });
  });
});

describe("stored file integrity (ADR-068)", () => {
  it("AC-SCORE-02.3 the provider's SHA-256 differs from the recorded one: no model call, every run fails with file_mismatch, the provider copy is deleted", async () => {
    const store = createMemoryStore({
      versions: [sampleVersion("v-1")],
      runs: pendingRuns("v-1", ["logo", "brand", "mas"]),
      openObject: async () => ({ body: new Uint8Array([0x25, 0x50, 0x44, 0x46]), sizeBytes: 4, mimeType: "application/pdf", sha256: "a".repeat(64) }),
    });
    const { provider, log } = scriptedProvider();
    const upload = provider.uploadFile.bind(provider);
    provider.uploadFile = async (input) => ({ ...(await upload(input)), sha256: "b".repeat(64) });
    const out = await handleScoringMessage({ kind: "score", versionId: "v-1" }, { store, provider, now: clock().now });

    expect(out).toEqual({ ack: true });
    expect(log.calls).toEqual([]);
    expect(log.deletes).toContain("files/f1");
    expect((await store.listRuns("v-1")).map((r) => [r.status, r.errorCode])).toEqual([
      ["failed", "file_mismatch"],
      ["failed", "file_mismatch"],
      ["failed", "file_mismatch"],
    ]);
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
  });
});

describe("pacing and the daily cap", () => {
  it("AC-SCORE-11.1 the cap is 6 and 6 calls were made today: the runs fail with quota_reached without calling the provider and the version is scoring_failed", async () => {
    const store = oneVersion();
    const pacing = createMemoryPacingStore();
    pacing.setCalls("gemini", "2026-12-07", 6);
    const c = clock();
    const limiter = createLimiter({ provider: "gemini", dailyCap: 6, maxConcurrent: 2, minIntervalMs: 0, pauseMs: 60_000, maxWaitMs: 60_000 }, { store: pacing, now: c.now });
    const { provider, log } = scriptedProvider();
    const out = await handleScoringMessage({ kind: "score", versionId: "v-1" }, { store, provider, now: c.now, ...limiter });

    expect(out).toEqual({ ack: true });
    expect(log.calls).toEqual([]);
    expect(log.uploads).toBe(0);
    expect((await store.listRuns("v-1")).map((r) => [r.status, r.errorCode])).toEqual([
      ["failed", "quota_reached"],
      ["failed", "quota_reached"],
      ["failed", "quota_reached"],
    ]);
    expect(store.state.versions.get("v-1")!.status).toBe("scoring_failed");
    expect(QUOTA_MESSAGE).toBe("daily AI quota reached");
  });

  it("AC-SCORE-11.1 the cap reached in the middle of a version fails the remaining runs the same way", async () => {
    const store = oneVersion();
    const pacing = createMemoryPacingStore();
    pacing.setCalls("gemini", "2026-12-07", 4);
    const limiter = createLimiter({ provider: "gemini", dailyCap: 6, maxConcurrent: 2, minIntervalMs: 0, pauseMs: 60_000, maxWaitMs: 60_000 }, { store: pacing, now: clock().now });
    const { provider, log } = scriptedProvider();
    await handleScoringMessage({ kind: "score", versionId: "v-1" }, { store, provider, now: clock().now, ...limiter });
    expect(log.calls).toHaveLength(2);
    expect((await store.listRuns("v-1")).filter((r) => r.errorCode === "quota_reached")).toHaveLength(1);
  });

  it("AC-SCORE-11.2 five versions submitted together: no more than 2 model calls are ever in flight", async () => {
    const ids = ["v-1", "v-2", "v-3", "v-4", "v-5"];
    const store = createMemoryStore({ versions: ids.map((id) => sampleVersion(id)), runs: ids.flatMap((id) => pendingRuns(id)) });
    const pacing = createMemoryPacingStore();
    // Real time here: the slots are what is being measured, and the fake provider takes 1 ms per call.
    const limiter = createLimiter({ provider: "gemini", dailyCap: 150, maxConcurrent: 2, minIntervalMs: 0, pauseMs: 60_000, maxWaitMs: 60_000 }, { store: pacing, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 2))) });
    const { provider, log } = scriptedProvider();
    await Promise.all(ids.map((id) => handleScoringMessage({ kind: "score", versionId: id }, { store, provider, ...limiter })));

    expect(log.calls).toHaveLength(15);
    expect(log.maxInFlight).toBeLessThanOrEqual(2);
    expect(log.maxInFlight).toBe(2);
    expect(ids.every((id) => store.state.versions.get(id)!.status === "in_review")).toBe(true);
    expect(pacing.usage.get("2026-12-07|gemini")?.calls ?? [...pacing.usage.values()][0]!.calls).toBe(15);
  });

  it("repeated 429s pause the limiter for 60 s", async () => {
    const pacing = createMemoryPacingStore();
    const c = clock();
    const limiter = createLimiter({ provider: "gemini", dailyCap: 150, maxConcurrent: 2, minIntervalMs: 0, pauseMs: 60_000, maxWaitMs: 1_000 }, { store: pacing, now: c.now, sleep: async (ms) => void c.advance(ms) });
    const run = pendingRuns("v-x", ["brand"])[0]!;
    const e429 = new LlmError("rate_limited", "429", { transient: true, status: 429 });
    for (let i = 0; i < 2; i++) {
      await limiter.beforeCall!(run);
      await limiter.afterCall!(run, { ok: false, inputTokens: 0, outputTokens: 0, error: e429 });
    }
    await expect(limiter.beforeCall!(run)).rejects.toMatchObject({ code: "rate_limited", transient: true });
    c.advance(60_000);
    await expect(limiter.beforeCall!(run)).resolves.toBeUndefined();
  });
});
