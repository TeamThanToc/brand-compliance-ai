// Owner: M2 (Ownership.md). In-memory ScoringStore with the same guarantees as the Postgres one: conditional
// lease, one result per run (UNIQUE run_id), insert-only results, transitions only from `scoring`. For tests.
import type { RunErrorCode, VersionStatus } from "@bcai/contracts";
import type { ProviderFileRow, ProviderFileStore } from "../provider-file.js";
import type { PromptAllowedMark } from "./request.js";
import { measurementsKeyOf } from "./domain.js";
import { claimsKeyOf } from "./job.js";
import type { NewFinding, NewResult, RunRow, ScoringStore, ScoringVersion, StoredResult } from "./store.js";

export interface MemoryState {
  versions: Map<string, ScoringVersion>;
  runs: Map<string, RunRow>;
  results: StoredResult[];
  raw: Map<string, string>;
  providerFiles: Map<string, ProviderFileRow>;
  statusLog: { versionId: string; from: VersionStatus; to: VersionStatus; at: Date }[];
  allowedMarks: PromptAllowedMark[];
  /** Versions that a newer version of their asset supersedes. */
  supersededVersions: Set<string>;
  /** Queries made by scheduled work (findScoringVersions), to check FR-SCORE-09's hourly budget. */
  queries: number;
}

export function createMemoryStore(
  seed: { versions?: ScoringVersion[]; runs?: RunRow[]; openObject?: ScoringStore["openObject"] } = {},
) {
  const state: MemoryState = {
    versions: new Map((seed.versions ?? []).map((v) => [v.id, { ...v }])),
    runs: new Map((seed.runs ?? []).map((r) => [r.id, { ...r }])),
    results: [],
    raw: new Map(),
    providerFiles: new Map(),
    statusLog: [],
    allowedMarks: [],
    supersededVersions: new Set(),
    queries: 0,
  };
  let resultSeq = 0;

  const pf = (v: string, p: string) => `${v}|${p}`;
  const providerFiles: ProviderFileStore = {
    async get(versionId, provider) {
      const row = state.providerFiles.get(pf(versionId, provider));
      return row ? { ...row } : null;
    },
    async insert(row) {
      const k = pf(row.versionId, row.provider);
      if (!state.providerFiles.has(k)) state.providerFiles.set(k, { ...row });
      return { ...state.providerFiles.get(k)! };
    },
    async replace(row) {
      state.providerFiles.set(pf(row.versionId, row.provider), { ...row });
      return { ...row };
    },
    async markDeleted(versionId, provider, at) {
      const row = state.providerFiles.get(pf(versionId, provider));
      if (row) row.deletedAt = at;
    },
  };

  const setStatus = (versionId: string, to: VersionStatus, at: Date) => {
    const v = state.versions.get(versionId)!;
    state.statusLog.push({ versionId, from: v.status, to, at });
    v.status = to;
    v.statusChangedAt = at;
  };

  const store: ScoringStore & {
    state: MemoryState;
    addRuns(runs: RunRow[]): void;
    setVersionStatus(versionId: string, to: VersionStatus, at?: Date): void;
    resultsFor(versionId: string): StoredResult[];
  } = {
    state,
    providerFiles,
    addRuns(runs) {
      for (const r of runs) state.runs.set(r.id, { ...r });
    },
    setVersionStatus(versionId, to, at = new Date(0)) {
      setStatus(versionId, to, at);
    },
    resultsFor(versionId) {
      return state.results.filter((r) => r.versionId === versionId);
    },
    async getVersion(versionId) {
      const v = state.versions.get(versionId);
      return v ? structuredClone(v) : null;
    },
    async listRuns(versionId) {
      const latest = new Map<string, RunRow>();
      for (const r of state.runs.values()) {
        if (r.versionId !== versionId) continue;
        const cur = latest.get(r.checkType);
        if (!cur || r.round > cur.round) latest.set(r.checkType, r);
      }
      return [...latest.values()].map((r) => ({ ...r }));
    },
    async takeLease(runId, now, leaseMs) {
      const r = state.runs.get(runId);
      if (!r) return null;
      const free = r.status === "pending" || (r.status === "running" && (r.leaseUntil?.getTime() ?? 0) < now.getTime());
      if (!free) return null;
      r.status = "running";
      r.leaseUntil = new Date(now.getTime() + leaseMs);
      r.attempts += 1;
      return { ...r };
    },
    async completeRun(result: NewResult, findings: NewFinding[], now: Date) {
      if (state.results.some((x) => x.runId === result.runId)) return; // UNIQUE(run_id): a duplicate is harmless
      state.results.push({ ...structuredClone(result), id: `result-${++resultSeq}`, createdAt: now, findings: structuredClone(findings) });
      const r = state.runs.get(result.runId)!;
      r.status = "succeeded";
      r.errorCode = null;
      r.leaseUntil = null;
      r.settledAt = now;
    },
    async releaseRun(runId, code) {
      const r = state.runs.get(runId)!;
      r.status = "pending";
      r.errorCode = code;
      r.leaseUntil = null;
    },
    async failRun(runId: string, code: RunErrorCode, _message: string, now: Date) {
      const r = state.runs.get(runId)!;
      if (r.status === "succeeded" || r.status === "na") return;
      r.status = "failed";
      r.errorCode = code;
      r.leaseUntil = null;
      r.settledAt = now;
    },
    async settleVersion(versionId, to, now) {
      const v = state.versions.get(versionId);
      if (!v || v.status !== "scoring") return false;
      setStatus(versionId, to, now);
      return true;
    },
    async saveRaw(runId, text) {
      const key = `raw/${runId}.json`;
      state.raw.set(key, text);
      return key;
    },
    async openObject(versionId) {
      if (seed.openObject) return seed.openObject(versionId);
      return { body: new Uint8Array([0x25, 0x50, 0x44, 0x46]), sizeBytes: 4, mimeType: "application/pdf" };
    },
    async allowedMarks() {
      return state.allowedMarks;
    },
    async findScoringVersions() {
      state.queries++;
      return [...state.versions.values()].filter((v) => v.status === "scoring").map((v) => ({ versionId: v.id, since: v.statusChangedAt }));
    },
    async isLatestVersion(versionId) {
      return !state.supersededVersions.has(versionId);
    },
    async findReusable(key) {
      const hit = state.results.find((r) => {
        const v = state.versions.get(r.versionId);
        if (!v || r.reused) return false;
        if (key.campaignId && v.campaignId && v.campaignId !== key.campaignId) return false;
        if (key.channel && v.channel !== key.channel) return false;
        if (key.intent && v.intent !== key.intent) return false;
        if (key.caption !== undefined && (v.caption ?? "") !== (key.caption ?? "")) return false;
        if (key.claimsKey !== undefined && claimsKeyOf(v.claims) !== key.claimsKey) return false;
        if (key.measurementsKey !== undefined && measurementsKeyOf(v.measurements) !== key.measurementsKey) return false;
        return v.sha256 === key.sha256 && v.packKey === key.packKey && r.checkType === key.checkType && r.promptVersion === key.promptVersion && r.modelId === key.modelId;
      });
      return hit ? structuredClone(hit) : null;
    },
    async startRetryRound(versionId, checks, round, now) {
      const v = state.versions.get(versionId);
      if (!v || v.status !== "scoring_failed") return false;
      for (const checkType of checks) {
        const id = `run-${versionId}-${checkType}-r${round}`;
        state.runs.set(id, { id, versionId, checkType, round, status: "pending", attempts: 0, leaseUntil: null, errorCode: null, createdAt: now, settledAt: null });
      }
      setStatus(versionId, "scoring", now);
      return true;
    },
  };
  return store;
}
export type MemoryStore = ReturnType<typeof createMemoryStore>;
