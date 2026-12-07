// Owner: Leader (Ownership.md). Shared rules of the prototype's fake server: session, membership and
// role checks (SRS.md §2.2), history rows (FR-HIST-01), notifications (FR-NOTIF-01), bands (FR-SCORE-07),
// latest / superseded (ADR-043). The real rules live in packages/domain; this mirrors them for the demo.
import type {
  ApiErrorCode,
  AuditEvent,
  AuditOutcome,
  Band,
  Campaign,
  CheckType,
  EmailStatus,
  NotificationKind,
  Role,
  User,
} from "@bcai/contracts";
import { ApiRequestError, newRequestId } from "../errors";
import { db, save, type MockState, type MockVersion } from "./db";
import { tickScoring } from "./scoring-sim";

// ------------------------------------------------------------------ call wrapper

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Background work of other modules (for example guideline extraction) moved forward before each request. */
const tickers: ((s: MockState) => void)[] = [];
export function onTick(fn: (s: MockState) => void): void {
  tickers.push(fn);
}

/** Runs one fake request: a short network delay, the background clocks, the handler, then a saved snapshot. */
export async function call<T>(handler: (s: MockState) => T, latencyMs = 140 + Math.random() * 160): Promise<T> {
  await sleep(latencyMs);
  const s = db();
  tickScoring(s);
  for (const t of tickers) t(s);
  try {
    const out = handler(s);
    save();
    return structuredClone(out);
  } catch (e) {
    save(); // denied / blocked history rows are kept
    throw e;
  }
}

export function fail(code: ApiErrorCode, message?: string, details?: unknown): never {
  throw new ApiRequestError(code, message, undefined, details);
}

export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

export function nextId(s: MockState, prefix: string): string {
  s.seq.id += 1;
  return `${prefix}_${s.seq.id}`;
}

export function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

/** Runs once per idempotency key and returns the same answer on a repeat (FR-ASSET-04, FR-REL-02). */
export function once<T>(s: MockState, scope: string, key: string | undefined, fn: () => T): T {
  if (!key) return fn();
  const k = `${scope}:${key}`;
  if (k in s.idempotency) return s.idempotency[k] as T;
  const out = fn();
  s.idempotency[k] = out;
  return out;
}

// ------------------------------------------------------------------ session and roles

export function currentUser(s: MockState): User | null {
  return s.users.find((u) => u.id === s.session.userId) ?? null;
}

export function requireUser(s: MockState): User {
  const u = currentUser(s);
  if (!u) fail("FORBIDDEN", "Your session has ended. Sign in again.");
  return u;
}

export function isOrgAdmin(u: User): boolean {
  return u.orgRole === "org_admin";
}

export function rolesIn(s: MockState, campaignId: string, userId: string): Role[] {
  return s.memberships.find((m) => m.campaignId === campaignId && m.userId === userId)?.roles ?? [];
}

export function campaignRolesOf(s: MockState, userId: string): Record<string, Role[]> {
  const out: Record<string, Role[]> = {};
  for (const m of s.memberships) if (m.userId === userId) out[m.campaignId] = [...m.roles];
  return out;
}

export function getCampaign(s: MockState, campaignId: string): Campaign {
  const c = s.campaigns.find((x) => x.id === campaignId);
  if (!c) fail("NOT_FOUND");
  return c;
}

/** Members and org admins may read a campaign; everyone else gets NOT_FOUND (no existence leak, FR-ROLE-03). */
export function requireCampaignRead(s: MockState, u: User, campaignId: string): Campaign {
  const c = getCampaign(s, campaignId);
  if (!isOrgAdmin(u) && rolesIn(s, campaignId, u.id).length === 0) fail("NOT_FOUND");
  return c;
}

export function hasRole(s: MockState, u: User, campaignId: string, role: Role): boolean {
  return rolesIn(s, campaignId, u.id).includes(role);
}

/** A campaign role is required; a denied history row is written (FR-HIST-01). */
export function requireRole(s: MockState, u: User, campaignId: string, roles: Role[], action: string, ref?: Partial<AuditEvent>): void {
  requireCampaignRead(s, u, campaignId);
  if (roles.some((r) => hasRole(s, u, campaignId, r))) return;
  deny(s, u, action, "FORBIDDEN", `Requires campaign role ${roles.join(" or ")}.`, { campaignId, ...ref });
}

export function requireOrgAdmin(s: MockState, u: User, action: string): void {
  if (isOrgAdmin(u)) return;
  deny(s, u, action, "FORBIDDEN", "Requires org admin.", {});
}

export function requireActiveCampaign(c: Campaign): void {
  if (c.status !== "active" || new Date(c.endsAt).getTime() < Date.now()) fail("CAMPAIGN_INACTIVE");
}

/** Writes a denied row, then throws. */
export function deny(s: MockState, u: User, action: string, code: ApiErrorCode, reason: string, ref: Partial<AuditEvent>): never {
  const requestId = newRequestId();
  record(s, u, action, { ...ref, outcome: "denied", reason: `${code}: ${reason}`, requestId, detail: { errorCode: code } });
  throw new ApiRequestError(code, undefined, requestId);
}

// ------------------------------------------------------------------ lookups

export function getVersion(s: MockState, versionId: string): MockVersion {
  const v = s.versions.find((x) => x.id === versionId);
  if (!v) fail("NOT_FOUND");
  return v;
}

export function assetOf(s: MockState, v: { assetId: string }) {
  const a = s.assets.find((x) => x.id === v.assetId);
  if (!a) fail("NOT_FOUND");
  return a;
}

export function userName(s: MockState, userId: string | null | undefined): string {
  if (!userId) return "—";
  if (userId === "system") return "System";
  return s.users.find((u) => u.id === userId)?.displayName ?? userId;
}

/** Reads a version the user may see: the version, its asset and its campaign. */
export function readVersion(s: MockState, u: User, versionId: string) {
  const version = getVersion(s, versionId);
  const asset = assetOf(s, version);
  const campaign = requireCampaignRead(s, u, asset.campaignId);
  return { version, asset, campaign };
}

/** The latest version of an asset: the highest number that is not discarded (ADR-043). */
export function latestVersion(s: MockState, assetId: string): MockVersion | null {
  return (
    s.versions
      .filter((v) => v.assetId === assetId && v.status !== "discarded")
      .sort((a, b) => b.versionNo - a.versionNo)[0] ?? null
  );
}

export function isLatest(s: MockState, v: MockVersion): boolean {
  return latestVersion(s, v.assetId)?.id === v.id;
}

export function isSuperseded(s: MockState, v: MockVersion): boolean {
  return v.status === "approved" && !isLatest(s, v);
}

export function inFlight(s: MockState, assetId: string): MockVersion | null {
  return s.versions.find((v) => v.assetId === assetId && ["draft", "scoring", "in_review"].includes(v.status)) ?? null;
}

export function versionUrl(s: MockState, v: MockVersion, suffix = ""): string {
  const a = assetOf(s, v);
  return `/campaigns/${a.campaignId}/assets/${a.id}/versions/${v.id}${suffix}`;
}

// ------------------------------------------------------------------ bands (FR-SCORE-07, FR-REVIEW-04)

const RANK: Record<Exclude<Band, "na">, number> = { fail: 0, review: 1, pass: 2 };

/** The latest round's run per check. */
export function latestRuns(s: MockState, versionId: string) {
  const out: Partial<Record<CheckType, MockState["runs"][number]>> = {};
  for (const r of s.runs.filter((x) => x.versionId === versionId)) {
    const cur = out[r.checkType];
    if (!cur || r.round > cur.round) out[r.checkType] = r;
  }
  return out;
}

/** Effective band per check after overrides, and the overall band (lowest of the checks that are not N/A). */
export function effectiveBands(s: MockState, versionId: string) {
  const runs = latestRuns(s, versionId);
  const bands: Record<CheckType, Band | null> = { logo: null, brand: null, mas: null };
  for (const ct of ["logo", "brand", "mas"] as CheckType[]) {
    const run = runs[ct];
    if (!run) continue;
    if (run.status === "na") {
      bands[ct] = "na";
      continue;
    }
    // A reused result belongs to an earlier run; the newest result of the check counts.
    const result = s.results
      .filter((r) => r.versionId === versionId && r.checkType === ct)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!result || run.status !== "succeeded") continue;
    const override = s.decisions
      .filter((d) => d.versionId === versionId && d.kind === "override" && d.checkType === ct)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    bands[ct] = (override?.toBand as Band | undefined) ?? result.band;
  }
  const settled = Object.values(bands);
  let overall: Band | null = null;
  if (settled.every((b) => b !== null)) {
    const scored = settled.filter((b): b is Exclude<Band, "na"> => b !== "na" && b !== null);
    overall = scored.length === 0 ? "na" : scored.reduce((m, b) => (RANK[b] < RANK[m] ? b : m), "pass" as Exclude<Band, "na">);
  }
  return { ...bands, overall };
}

// ------------------------------------------------------------------ history and notifications

export function sgtStamp(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} SGT`;
}

/** Appends a history row (FR-HIST-01). Actor "system" is the scoring worker. */
export function record(
  s: MockState,
  actor: User | "system",
  action: string,
  ref: Partial<AuditEvent> & { outcome?: AuditOutcome },
): AuditEvent {
  s.seq.event += 1;
  const at = nowIso();
  const actorId = actor === "system" ? "system" : actor.id;
  const campaignId = ref.campaignId ?? null;
  const roles: AuditEvent["actorRoles"] =
    actor === "system"
      ? ["system"]
      : [...(campaignId ? rolesIn(s, campaignId, actor.id) : []), ...(isOrgAdmin(actor) ? (["org_admin"] as const) : [])];
  const ev: AuditEvent = {
    id: s.seq.event,
    eventId: `evt_${pad(s.seq.event, 3)}`,
    at,
    atSgt: sgtStamp(at),
    actorId,
    actorName: actor === "system" ? "System" : actor.displayName,
    actorRoles: roles,
    action,
    outcome: ref.outcome ?? "ok",
    reason: ref.reason ?? null,
    campaignId,
    assetId: ref.assetId ?? null,
    versionId: ref.versionId ?? null,
    displayRef: ref.displayRef ?? null,
    fileSha256: ref.fileSha256 ?? null,
    runId: ref.runId ?? null,
    packRef: ref.packRef ?? null,
    decisionId: ref.decisionId ?? null,
    releaseId: ref.releaseId ?? null,
    requestId: ref.requestId ?? newRequestId(),
    detail: ref.detail ?? {},
  };
  s.auditEvents.push(ev);
  return ev;
}

/** The history reference of a version. */
export function versionRef(s: MockState, v: MockVersion): Partial<AuditEvent> {
  const a = assetOf(s, v);
  return { campaignId: a.campaignId, assetId: a.id, versionId: v.id, displayRef: v.displayRef };
}

export function notify(
  s: MockState,
  userIds: string[],
  n: { kind: NotificationKind; title: string; message: string; targetUrl: string; versionId: string; email: boolean },
): void {
  for (const userId of new Set(userIds)) {
    const emailStatus: EmailStatus = n.email ? "sent" : "none";
    s.notifications.push({
      id: nextId(s, "ntf"),
      userId,
      kind: n.kind,
      title: n.title,
      message: n.message,
      targetUrl: n.targetUrl,
      versionId: n.versionId,
      createdAt: nowIso(),
      readAt: null,
      emailStatus,
    });
  }
}

/** Denied and blocked rows are shown to campaign Admins and org admins only (SRS.md §2.2). */
export function visibleEvents(s: MockState, u: User, campaignId: string, events: AuditEvent[]): AuditEvent[] {
  const all = isOrgAdmin(u) || hasRole(s, u, campaignId, "admin");
  return events.filter((e) => all || e.outcome === "ok");
}

export function membersWithRole(s: MockState, campaignId: string, role: Role): string[] {
  return s.memberships.filter((m) => m.campaignId === campaignId && m.roles.includes(role)).map((m) => m.userId);
}
