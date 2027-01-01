// Owner: M4 (Ownership.md). The seven release gates (FR-REL-02, ADR-032, ADR-043). Pure: the API
// gathers the facts, this decides. The same evaluation feeds the release list preview (FR-REL-01)
// and the release itself, so the Admin sees exactly what will be checked.
import type { CampaignStatus, ReleaseGateStatus, RulePackStatus, VersionStatus } from "@bcai/contracts";

/** Short names, in gate order; the same words as the release screen (apps/web/src/lib/copy.ts). */
export const GATE_NAMES = ["Approved", "Latest", "Hash", "Active", "Pack", "Marks", "Separation"] as const;

/** Everything the gates look at, read at the moment of the check. */
export interface ReleaseFacts {
  version: {
    status: VersionStatus;
    versionNo: number;
    /** SHA-256 recorded at upload. */
    sha256: string;
    preparedBy: string;
  };
  /** Number of the asset's latest version: the highest one not discarded (ADR-043). */
  latestVersionNo: number;
  /** SHA-256 of the stored file as R2 reports it; null when it could not be read. */
  storedSha256: string | null;
  campaign: { status: CampaignStatus; endsAt: string };
  /** Rule packs used by the runs of the version, e.g. `NF-PACK-SG-PRINT@1.0.0`. */
  packs: readonly { ref: string; status: RulePackStatus }[];
  /** Allowed marks Check 01 relied on. */
  marks: readonly { label: string; validFrom: string; validUntil: string }[];
  /** The Checker who approved the version; null when there is no approval. */
  approverId: string | null;
  releaser: { userId: string; isCampaignAdmin: boolean };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `2026-11-30T15:59:59Z` → `30 Nov 2026`, the calendar day in Singapore. */
export function sgtDay(isoUtc: string): string {
  const d = new Date(new Date(isoUtc).getTime() + 8 * 3600 * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** `2026-12-01T02:00:00Z` → `2026-12-01 10:00:00 SGT`, the timestamp format of the screens and the manifest. */
export function sgtStamp(isoUtc: string): string {
  const ms = new Date(isoUtc).getTime();
  if (Number.isNaN(ms)) throw new RangeError(`Not a date: ${isoUtc}`);
  return new Date(ms + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " SGT";
}

/** Plain-words reason of each gate (FR-REL-03). */
export const GATE_MESSAGES = {
  1: () => "Version is not in Approved status.",
  2: (latestNo: number) => `v${latestNo} exists; only the latest version can be released.`,
  3: (unread: boolean) => (unread ? "Stored file checksum could not be read." : "Stored file checksum does not match the upload hash."),
  4: (status: CampaignStatus, endedOnSgt: string | null) =>
    status === "active"
      ? `Campaign ended on ${endedOnSgt} (Singapore time).`
      : `Campaign is ${status}; only an active campaign can release.${endedOnSgt ? ` It ended on ${endedOnSgt} (Singapore time).` : ""}`,
  5: (packRef: string) => `Rule pack ${packRef} was revoked after scoring.`,
  6: (markLabel: string, validUntilSgt: string) => `Allowed mark '${markLabel}' expired on ${validUntilSgt}.`,
  7: () => "Separation of duties: you prepared or approved this version.",
} as const;

const ms = (iso: string) => new Date(iso).getTime();

/** The latest version number of an asset: the highest one that is not discarded (ADR-043). */
export function latestVersionNo(versions: readonly { versionNo: number; status: VersionStatus }[]): number | null {
  const live = versions.filter((v) => v.status !== "discarded").map((v) => v.versionNo);
  return live.length ? Math.max(...live) : null;
}

/**
 * Evaluates all seven gates, never stopping at the first failure (FR-REL-02).
 * @param now  the moment of the check; Singapore time only matters for the wording.
 */
export function evaluateReleaseGates(f: ReleaseFacts, now: Date): ReleaseGateStatus[] {
  const t = now.getTime();
  const ended = ms(f.campaign.endsAt) < t;
  const revoked = f.packs.find((p) => p.status === "revoked");
  const expired = f.marks.find((m) => ms(m.validFrom) > t || ms(m.validUntil) < t);
  const separated = f.releaser.isCampaignAdmin && f.releaser.userId !== f.version.preparedBy && f.releaser.userId !== f.approverId;

  const checks: [boolean, () => string][] = [
    [f.version.status === "approved", () => GATE_MESSAGES[1]()],
    [f.version.versionNo === f.latestVersionNo, () => GATE_MESSAGES[2](f.latestVersionNo)],
    [f.storedSha256 !== null && f.storedSha256 === f.version.sha256, () => GATE_MESSAGES[3](f.storedSha256 === null)],
    [f.campaign.status === "active" && !ended, () => GATE_MESSAGES[4](f.campaign.status, ended ? sgtDay(f.campaign.endsAt) : null)],
    [!revoked, () => GATE_MESSAGES[5](revoked?.ref ?? "")],
    [!expired, () => GATE_MESSAGES[6](expired?.label ?? "", expired ? sgtDay(expired.validUntil) : "")],
    [separated, () => GATE_MESSAGES[7]()],
  ];
  return checks.map(([passed, message], i) => ({ gate: i + 1, name: GATE_NAMES[i]!, passed, failureMessage: passed ? null : message() }));
}

/** How a refused release is answered and recorded (FR-REL-03). */
export interface ReleaseRefusal {
  /** SEPARATION_OF_DUTIES when gate 7 fails (AC-REL-03.3), else GATE_BLOCKED. */
  code: "SEPARATION_OF_DUTIES" | "GATE_BLOCKED";
  /** History outcome: a separation failure is a denied attempt, any other a blocked one. */
  outcome: "denied" | "blocked";
  failingGates: number[];
  /** `Gate 2: v3 exists; … Gate 4: …`, for the history row. */
  reason: string;
}

/** Null when every gate passes. */
export function refusalOf(gates: readonly ReleaseGateStatus[]): ReleaseRefusal | null {
  const failing = gates.filter((g) => !g.passed);
  if (failing.length === 0) return null;
  const separation = failing.some((g) => g.gate === 7);
  return {
    code: separation ? "SEPARATION_OF_DUTIES" : "GATE_BLOCKED",
    outcome: separation ? "denied" : "blocked",
    failingGates: failing.map((g) => g.gate),
    reason: failing.map((g) => `Gate ${g.gate}: ${g.failureMessage}`).join(" "),
  };
}
