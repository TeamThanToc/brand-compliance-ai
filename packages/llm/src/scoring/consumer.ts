// Owner: M2 (Ownership.md). Queue messages, the watchdog, the hourly sweep and Retry by a person
// (FR-SCORE-08, FR-SCORE-09, FR-SCORE-10; Architecture.md §7, ADR-012, ADR-035). The Worker's `queue` and
// `scheduled` handlers call these; the database is the job state, the queue only delivers work.
import type { CheckType } from "@bcai/contracts";
import { WATCHDOG_DELAY_MS, planRetry, retryDelayMs, watchdogTimeouts } from "./domain.js";
import { runScoringJob, settleIfDone, type JobDeps } from "./job.js";
import type { ScoringStore } from "./store.js";
import type { LlmProvider } from "../provider.js";

export type ScoringMessage = { kind: "score"; versionId: string } | { kind: "watchdog"; versionId: string };

/** The queue producer (Cloudflare Queues `send` with `delaySeconds`). */
export interface ScoringQueue {
  send(message: ScoringMessage, opts?: { delaySeconds?: number }): Promise<void>;
}

export type MessageOutcome = { ack: true } | { ack: false; retryDelaySeconds: number };

export interface ConsumerDeps extends JobDeps {
  random?: () => number;
}

/** Handles one message. `ack: false` means call `message.retry({ delaySeconds })`. */
export async function handleScoringMessage(message: ScoringMessage, deps: ConsumerDeps): Promise<MessageOutcome> {
  if (message.kind === "watchdog") {
    await handleWatchdog(message.versionId, deps);
    return { ack: true };
  }
  const result = await runScoringJob(message.versionId, deps);
  if (!result.retry) return { ack: true };
  const ms = retryDelayMs(Math.max(result.maxAttempts, 1), { retryAfterMs: result.retryAfterMs, ...(deps.random ? { random: deps.random } : {}) });
  return { ack: false, retryDelaySeconds: Math.ceil(ms / 1000) };
}

/**
 * At +10 minutes: if the version is still `scoring` from the same Submit or Retry, its unfinished runs fail with
 * `timeout` and the version moves to `scoring_failed`. A watchdog from an earlier round is ignored.
 */
export async function handleWatchdog(versionId: string, deps: Pick<JobDeps, "store" | "provider" | "now">): Promise<"timed_out" | "ignored"> {
  const now = (deps.now ?? (() => new Date()))();
  const version = await deps.store.getVersion(versionId);
  if (!version || version.status !== "scoring") return "ignored";
  if (now.getTime() - version.statusChangedAt.getTime() < WATCHDOG_DELAY_MS) return "ignored";
  const runs = await deps.store.listRuns(versionId);
  for (const id of watchdogTimeouts(version.status, runs)) {
    await deps.store.failRun(id, "timeout", "Scoring did not finish within 10 minutes", now);
  }
  await settleIfDone(versionId, deps);
  return "timed_out";
}

/**
 * Hourly backstop (cron): one query for versions in `scoring`. Those past the watchdog time are timed out; the
 * others get their work message again (a lost message, an expired lease). With nothing in `scoring` this is the
 * only query of the hour (ADR-035).
 */
export async function runSweep(deps: { store: ScoringStore; provider: LlmProvider; queue: ScoringQueue; now?: () => Date }): Promise<{ resent: string[]; timedOut: string[] }> {
  const now = (deps.now ?? (() => new Date()))();
  const resent: string[] = [];
  const timedOut: string[] = [];
  for (const { versionId, since } of await deps.store.findScoringVersions()) {
    if (now.getTime() - since.getTime() >= WATCHDOG_DELAY_MS) {
      if ((await handleWatchdog(versionId, deps)) === "timed_out") timedOut.push(versionId);
    } else {
      await deps.queue.send({ kind: "score", versionId });
      resent.push(versionId);
    }
  }
  return { resent, timedOut };
}

/** Sent after the Submit or Retry transaction commits: the work message and the watchdog 10 minutes later. */
export async function enqueueScoring(versionId: string, queue: ScoringQueue): Promise<void> {
  await queue.send({ kind: "score", versionId });
  await queue.send({ kind: "watchdog", versionId }, { delaySeconds: WATCHDOG_DELAY_MS / 1000 });
}

export type RetryOutcome = { ok: true; round: number; checks: CheckType[] } | { ok: false; code: "INVALID_TRANSITION" | "FORBIDDEN" };

/**
 * Retry by a person (FR-SCORE-10). `allowed` is the permission matrix's answer for the preparer or a campaign
 * Admin (FR-ROLE-03, M5); the version must be `scoring_failed` and the asset's latest version.
 */
export async function retryScoring(
  input: { versionId: string; allowed: boolean },
  deps: { store: ScoringStore; queue: ScoringQueue; now?: () => Date },
): Promise<RetryOutcome> {
  if (!input.allowed) return { ok: false, code: "FORBIDDEN" };
  const now = (deps.now ?? (() => new Date()))();
  const version = await deps.store.getVersion(input.versionId);
  if (!version) return { ok: false, code: "INVALID_TRANSITION" };
  const plan = planRetry({ versionStatus: version.status, isLatest: await deps.store.isLatestVersion(input.versionId), runs: await deps.store.listRuns(input.versionId) });
  if (!plan.ok) return plan;
  if (!(await deps.store.startRetryRound(input.versionId, plan.checks, plan.round, now))) return { ok: false, code: "INVALID_TRANSITION" };
  await enqueueScoring(input.versionId, deps.queue);
  return { ok: true, round: plan.round, checks: plan.checks };
}
