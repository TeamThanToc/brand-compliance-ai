// Owner: Leader (Ownership.md). The prototype's in-memory "server" data, seeded from fixtures/data/*.json
// (process doc, execution step 1). It lives in the browser and is kept in localStorage so a demo survives
// a reload; "Reset demo data" puts the fixtures back. Members replace module by module with the real API.
import type {
  AiUsageStatusResponse,
  AllowedMark,
  Asset,
  AssetVersion,
  AuditEvent,
  Campaign,
  CampaignMembership,
  CampaignPackMapping,
  CheckResult,
  CheckRun,
  Claim,
  Decision,
  Finding,
  Guideline,
  Invitation,
  Notification,
  PasswordResetToken,
  ReleaseRecord,
  Rule,
  RulePack,
  User,
} from "@bcai/contracts";
import aiUsageJson from "@bcai/fixtures/data/ai-usage.json";
import allowedMarksJson from "@bcai/fixtures/data/allowed-marks.json";
import assetsJson from "@bcai/fixtures/data/assets.json";
import auditEventsJson from "@bcai/fixtures/data/audit-events.json";
import campaignPacksJson from "@bcai/fixtures/data/campaign-packs.json";
import campaignsJson from "@bcai/fixtures/data/campaigns.json";
import claimsJson from "@bcai/fixtures/data/claims.json";
import decisionsJson from "@bcai/fixtures/data/decisions.json";
import findingsJson from "@bcai/fixtures/data/findings.json";
import guidelinesJson from "@bcai/fixtures/data/guidelines.json";
import invitationsJson from "@bcai/fixtures/data/invitations.json";
import membershipsJson from "@bcai/fixtures/data/memberships.json";
import notificationsJson from "@bcai/fixtures/data/notifications.json";
import passwordResetsJson from "@bcai/fixtures/data/password-resets.json";
import releasesJson from "@bcai/fixtures/data/releases.json";
import resultsJson from "@bcai/fixtures/data/results.json";
import rulePacksJson from "@bcai/fixtures/data/rule-packs.json";
import rulesJson from "@bcai/fixtures/data/rules.json";
import runsJson from "@bcai/fixtures/data/runs.json";
import usersJson from "@bcai/fixtures/data/users.json";
import versionsJson from "@bcai/fixtures/data/versions.json";

/** A stored version: the contract shape plus what only the fake server knows. */
export type MockVersion = AssetVersion & {
  /** Fixture link to the sample file (placeholder://…). */
  filePlaceholderUrl: string;
  /** Checksum R2 would report; differs from sha256 only to show release gate 3. */
  storedSha256: string;
  /** Allowed marks Check 01 relied on (release gate 6). */
  marksReliedOn: string[];
};

export type ScoringOutcome = "realistic" | "pass" | "fail" | "timeout" | "quota_reached";

export interface MockState {
  version: 1;
  users: User[];
  memberships: CampaignMembership[];
  campaigns: Campaign[];
  invitations: Invitation[];
  passwordResets: PasswordResetToken[];
  assets: Asset[];
  versions: MockVersion[];
  claims: Claim[];
  runs: CheckRun[];
  results: CheckResult[];
  findings: Finding[];
  decisions: Decision[];
  releases: ReleaseRecord[];
  auditEvents: AuditEvent[];
  notifications: Notification[];
  guidelines: Guideline[];
  rules: Rule[];
  rulePacks: RulePack[];
  campaignPacks: CampaignPackMapping[];
  allowedMarks: AllowedMark[];
  aiUsage: AiUsageStatusResponse;
  session: { userId: string | null; failedSignIns: number; lockedUntil: string | null };
  /** Demo passwords by user id (prototype only; the real API uses Better Auth). */
  passwords: Record<string, string>;
  seq: Record<"asset" | "claim" | "run" | "approval" | "decision" | "release" | "event" | "id", number>;
  demo: { scoringOutcome: ScoringOutcome };
  idempotency: Record<string, unknown>;
}

const KEY = "bcai.prototype.state.v1";

/** Password of every fixture account in the prototype (fictional demo data, ADR-022). */
export const DEMO_PASSWORD = "demo-password";

function maxNo(values: string[], re: RegExp): number {
  return values.reduce((m, v) => Math.max(m, Number(re.exec(v)?.[1] ?? 0)), 0);
}

function seed(): MockState {
  const as = <T>(x: unknown) => structuredClone(x) as T;
  const marks = as<AllowedMark[]>(allowedMarksJson);
  const results = as<CheckResult[]>(resultsJson);
  const findings = as<Finding[]>(findingsJson);
  const assets = as<Asset[]>(assetsJson);

  // Release gate 6: a mark is relied on when Check 01's result or findings name it.
  const reliedOn = (versionId: string) => {
    const logo = results.filter((r) => r.versionId === versionId && r.checkType === "logo");
    const text = [
      ...logo.map((r) => r.reason),
      ...findings.filter((f) => logo.some((r) => r.id === f.resultId)).map((f) => f.evidence),
    ].join(" ");
    const campaignId = assets.find((a) => a.id === versionId.replace(/^ver_as(\d+)_v\d+$/, "ast_$1"))?.campaignId;
    return marks
      .filter((m) => m.campaignId === campaignId && text.toLowerCase().includes(m.label.split(" ")[0]!.toLowerCase()))
      .map((m) => m.id);
  };

  const versions = (versionsJson as unknown as (AssetVersion & { filePlaceholderUrl: string })[]).map((v) => ({
    ...structuredClone(v),
    // Fixture evt_018: R2 reported a different checksum for AS-119 v1 (release gate 3).
    storedSha256: v.id === "ver_as119_v1" ? "f".repeat(64) : v.sha256,
    marksReliedOn: reliedOn(v.id),
  }));
  const runs = as<CheckRun[]>(runsJson);
  // Fixture runs still in progress (AS-107) restart from the moment the demo is seeded, so the
  // progress panel can be watched; they settle like a new submission.
  const started = new Date(Date.now() - 3000).toISOString().replace(/\.\d{3}Z$/, "Z");
  for (const r of runs) if (r.status === "pending" || r.status === "running") r.createdAt = started;
  const decisions = as<Decision[]>(decisionsJson);
  const releases = as<ReleaseRecord[]>(releasesJson);
  const events = as<AuditEvent[]>(auditEventsJson);
  const claims = as<Claim[]>(claimsJson);

  return {
    version: 1,
    users: as(usersJson),
    memberships: as(membershipsJson),
    campaigns: as(campaignsJson),
    invitations: as(invitationsJson),
    passwordResets: as(passwordResetsJson),
    assets,
    versions,
    claims,
    runs,
    results,
    findings,
    decisions,
    releases,
    auditEvents: events,
    notifications: as(notificationsJson),
    guidelines: as(guidelinesJson),
    rules: as(rulesJson),
    rulePacks: as(rulePacksJson),
    campaignPacks: as(campaignPacksJson),
    allowedMarks: marks,
    aiUsage: as(aiUsageJson),
    session: { userId: null, failedSignIns: 0, lockedUntil: null },
    passwords: Object.fromEntries((usersJson as { id: string }[]).map((u) => [u.id, DEMO_PASSWORD])),
    seq: {
      asset: maxNo(assets.map((a) => a.displayId), /AS-(\d+)/),
      claim: maxNo(claims.map((c) => c.displayId), /CLM-(\d+)/),
      run: maxNo(runs.map((r) => r.displayId), /RUN-(\d+)/),
      approval: maxNo(decisions.map((d) => d.displayId), /APR-(\d+)/),
      decision: maxNo(decisions.map((d) => d.displayId), /DEC-(\d+)/),
      release: maxNo(releases.map((r) => r.displayId), /REL-(\d+)/),
      event: events.reduce((m, e) => Math.max(m, e.id), 0),
      id: 1000,
    },
    // The fixture day is at its AI cap (UC-14); new demo submissions still score unless "quota_reached" is chosen.
    demo: { scoringOutcome: "realistic" },
    idempotency: {},
  };
}

function load(): MockState {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockState;
      if (parsed.version === 1) return parsed;
    }
  } catch {
    // A broken snapshot falls back to the fixtures.
  }
  return seed();
}

let state: MockState = load();

export function db(): MockState {
  return state;
}

export function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the demo keeps working in memory.
  }
}

/** Puts the fixtures back; keeps who is signed in. */
export function resetDemo(): void {
  const userId = state.session.userId;
  state = seed();
  state.session.userId = userId;
  save();
}

/** For tests: a fresh copy of the fixtures. */
export function resetForTest(): void {
  state = seed();
}
