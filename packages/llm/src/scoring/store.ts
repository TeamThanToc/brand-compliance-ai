// Owner: M2 (Ownership.md). What the scoring job needs from storage (Architecture.md §7: the rows are the job
// state; the queue only delivers work). apps/api implements it over Postgres and R2; tests use memory-store.ts.
import type { Channel, CheckType, FindingKind, Intent, Measurement, ResultBand, RuleSeverity, RunErrorCode, RunStatus, ScoreGate, Uncertainty, VersionStatus } from "@bcai/contracts";
import type { ScoringRule } from "./domain.js";
import type { ProviderFileStore } from "../provider-file.js";
import type { UploadInput } from "../provider.js";
import type { PromptAllowedMark, PromptClaim } from "./request.js";

/** A version being scored, with only what the job may use. */
export interface ScoringVersion {
  id: string;
  campaignId?: string;
  status: VersionStatus;
  channel: Channel;
  intent: Intent;
  caption: string | null;
  sha256: string;
  pageCount: number;
  claims: PromptClaim[];
  /** What the Maker's browser measured at Submit (ADR-071). */
  measurements: Measurement[];
  /** Rules of the pack each check uses: the pack recorded on the runs. */
  packRules: ScoringRule[];
  /** When the version entered its current status (Submit or Retry for `scoring`). */
  statusChangedAt: Date;
  /** The pack recorded on the runs, as `code@version` (part of the reuse key, FR-SCORE-12). */
  packKey: string;
}

/** What makes two results interchangeable (FR-SCORE-12, AI-ML.md §6). */
export interface ReuseKey {
  campaignId?: string;
  sha256: string;
  checkType: CheckType;
  packKey: string;
  promptVersion: string;
  modelId: string;
  channel?: Channel;
  intent?: Intent;
  caption?: string | null;
  claimsKey?: string;
  measurementsKey?: string;
}

export interface RunRow {
  id: string;
  versionId: string;
  checkType: CheckType;
  round: number;
  status: RunStatus;
  attempts: number;
  leaseUntil: Date | null;
  errorCode: RunErrorCode | null;
  createdAt: Date;
  settledAt: Date | null;
}

export interface NewFinding {
  kind: FindingKind;
  ruleId: string | null;
  ruleCode: string | null;
  quote: string | null;
  quoteVerified: boolean;
  evidence: string;
  page: number;
  region: { x: number; y: number; width: number; height: number; label?: string };
  severity: RuleSeverity | null;
  confidence: number;
  /** Concluded by code from a measurement or the comparison (ADR-071, ADR-072); used by the gates, not stored. */
  measured?: boolean;
}

/** One `check_result` row (insert-only, FR-SCORE-06). */
export interface NewResult {
  runId: string;
  versionId: string;
  checkType: CheckType;
  modelScore: number;
  finalScore: number;
  band: ResultBand;
  gatesApplied: ScoreGate[];
  reason: string;
  scopeNote: string | null;
  uncertainty: Uncertainty;
  modelId: string;
  promptVersion: string;
  schemaVersion: string;
  rawRef: string;
  reused: boolean;
  reusedFromResultId: string | null;
  /**
   * Allowed marks Check 01 relied on (`allowed_mark.id`), for release gate 6 (FR-REL-02). Empty for Checks 02
   * and 03; null only on a result written before this was recorded, which a reused result copies.
   */
  marksReliedOn: string[] | null;
}

export interface StoredResult extends NewResult {
  id: string;
  createdAt: Date;
  findings: NewFinding[];
}

export interface ScoringStore {
  getVersion(versionId: string): Promise<ScoringVersion | null>;
  /** Runs of the latest round of each check. */
  listRuns(versionId: string): Promise<RunRow[]>;
  /**
   * Conditional update: a `pending` run, or a `running` run whose lease expired, becomes `running` with
   * `lease_until = now + leaseMs` and `attempts + 1`. Returns null when another delivery holds it (FR-SCORE-03).
   */
  takeLease(runId: string, now: Date, leaseMs: number): Promise<RunRow | null>;
  /** In one transaction: insert the result and its findings, mark the run `succeeded`. A second call for the same run is ignored. */
  completeRun(result: NewResult, findings: NewFinding[], now: Date): Promise<void>;
  /** Transient failure: back to `pending`, lease cleared, attempts kept. `code` stays on the run until the next attempt settles. */
  releaseRun(runId: string, code: RunErrorCode): Promise<void>;
  failRun(runId: string, code: RunErrorCode, message: string, now: Date): Promise<void>;
  /** `scoring` → `in_review` or `scoring_failed`; false when the version is no longer `scoring`. */
  settleVersion(versionId: string, to: "in_review" | "scoring_failed", now: Date): Promise<boolean>;
  /** Stores the raw model answer in R2 and returns its key; never shown in the UI (FR-SCORE-06). */
  saveRaw(runId: string, text: string): Promise<string>;
  /** Opens the version's file in R2 as a stream, with the SHA-256 recorded at upload (ADR-068). */
  openObject(versionId: string): Promise<Pick<UploadInput, "body" | "sizeBytes" | "mimeType"> & { sha256?: string }>;
  /** Check 01 reference images: allowed marks valid for the channel, already in the provider's file store. */
  allowedMarks(versionId: string): Promise<PromptAllowedMark[]>;
  providerFiles: ProviderFileStore;

  /** Versions in `scoring` with the time they entered it: one query, used by the hourly sweep (FR-SCORE-09). */
  findScoringVersions(): Promise<{ versionId: string; since: Date }[]>;
  /** Whether the version is the latest of its asset, discarded versions aside (ADR-043). */
  isLatestVersion(versionId: string): Promise<boolean>;
  /**
   * In one transaction: insert `pending` runs of `round` for `checks` with the pack of the previous round, and move
   * the version `scoring_failed` → `scoring`. False when the version is no longer `scoring_failed` (FR-SCORE-10).
   */
  startRetryRound(versionId: string, checks: readonly CheckType[], round: number, now: Date): Promise<boolean>;
  /** The earliest original (not itself reused) result with this key, on any version, with its findings. */
  findReusable(key: ReuseKey): Promise<StoredResult | null>;
}
