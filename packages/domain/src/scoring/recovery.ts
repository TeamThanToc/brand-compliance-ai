// Owner: M2 (Ownership.md). Pure rules for getting out of trouble: retry back-off (FR-SCORE-08), the watchdog
// (FR-SCORE-09, ADR-035) and Retry by a person (FR-SCORE-10, ADR-012).
import type { CheckType, RunStatus, VersionStatus } from "@bcai/contracts";

/** Attempts per run, the first included (FR-SCORE-08). */
export const MAX_RUN_ATTEMPTS = 5;
/**
 * Back-off before attempts 2 to 5: about 10 s, 40 s, 80 s and 120 s. Together about 4 minutes, so a busy spell of the
 * provider passes, and the watchdog (10 minutes) still comes last (ADR-074).
 */
export const RETRY_BASE_MS: readonly number[] = [10_000, 40_000, 80_000, 120_000];
export const RETRY_JITTER = 0.2;
/** The watchdog fires this long after Submit or Retry. */
export const WATCHDOG_DELAY_MS = 10 * 60_000;

/**
 * Delay before the next attempt after `attempts` attempts. A provider hint (429) wins and is never shortened;
 * otherwise 10, 40, 80 then 120 s, ± 20 % jitter. `random` returns 0..1.
 */
export function retryDelayMs(attempts: number, opts: { retryAfterMs?: number | null; random?: () => number } = {}): number {
  if (opts.retryAfterMs != null && opts.retryAfterMs > 0) return Math.ceil(opts.retryAfterMs);
  const base = RETRY_BASE_MS[Math.min(Math.max(attempts, 1), RETRY_BASE_MS.length) - 1]!;
  const r = (opts.random ?? Math.random)();
  return Math.round(base * (1 - RETRY_JITTER + 2 * RETRY_JITTER * r));
}

export interface RunState {
  id: string;
  checkType: CheckType;
  round: number;
  status: RunStatus;
}

/** Runs the watchdog fails with `timeout`: every run of the latest round not yet settled. */
export function watchdogTimeouts(versionStatus: VersionStatus, runs: readonly RunState[]): string[] {
  if (versionStatus !== "scoring") return [];
  return runs.filter((r) => r.status === "pending" || r.status === "running").map((r) => r.id);
}

export type RetryPlan = { ok: true; checks: CheckType[]; round: number } | { ok: false; code: "INVALID_TRANSITION" };

/**
 * Retry by a person: only a `scoring_failed` version that is still the asset's latest, and only its failed checks,
 * in a new round. Succeeded and N/A checks keep their results; old failed runs stay in history (NF-OP-09).
 * Who may press it (the preparer or a campaign Admin) is checked by the permission matrix (FR-ROLE-03).
 */
export function planRetry(input: { versionStatus: VersionStatus; isLatest: boolean; runs: readonly RunState[] }): RetryPlan {
  if (input.versionStatus !== "scoring_failed" || !input.isLatest) return { ok: false, code: "INVALID_TRANSITION" };
  const latest = new Map<CheckType, RunState>();
  for (const r of input.runs) {
    const cur = latest.get(r.checkType);
    if (!cur || r.round > cur.round) latest.set(r.checkType, r);
  }
  const failed = [...latest.values()].filter((r) => r.status === "failed");
  if (failed.length === 0) return { ok: false, code: "INVALID_TRANSITION" };
  const round = Math.max(...[...latest.values()].map((r) => r.round)) + 1;
  const order: CheckType[] = ["logo", "brand", "mas"];
  return { ok: true, checks: failed.map((r) => r.checkType).sort((a, b) => order.indexOf(a) - order.indexOf(b)), round };
}
