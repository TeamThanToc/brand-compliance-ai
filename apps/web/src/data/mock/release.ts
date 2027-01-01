// Owner: M4 (Ownership.md). Prototype stand-in for the release routes (FR-REL-01 … 06, SCR-15, SCR-16):
// the seven gates re-checked on every attempt (ADR-032, ADR-043), the manifest and the export record.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { ReleaseGateStatus, ReleaseRecord, User } from "@bcai/contracts";
import { GATE_MESSAGES, GATE_NAMES, NOTIFICATION_TEXT } from "../../lib/copy";
import type { MockState, MockVersion } from "./db";
import {
  assetOf,
  call,
  effectiveBands,
  fail,
  getCampaign,
  hasRole,
  isOrgAdmin,
  latestRuns,
  latestVersion,
  nextId,
  notify,
  nowIso,
  once,
  pad,
  readVersion,
  record,
  requireCampaignRead,
  requireRole,
  requireUser,
  sgtStamp,
  userName,
  versionRef,
} from "./core";
import { ApiRequestError, newRequestId } from "../errors";
import { packRefOf } from "./scoring-sim";

const sgtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });

function approvalOf(s: MockState, v: MockVersion) {
  return s.decisions.filter((d) => d.versionId === v.id && d.kind === "approve").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** The seven release gates for this user, evaluated now (FR-REL-02). */
export function evaluateGates(s: MockState, u: User, v: MockVersion): ReleaseGateStatus[] {
  const asset = assetOf(s, v);
  const c = getCampaign(s, asset.campaignId);
  const latest = latestVersion(s, v.assetId);
  const approval = approvalOf(s, v);
  const runs = Object.values(latestRuns(s, v.id));
  const revoked = runs.map((r) => s.rulePacks.find((p) => p.id === r.packId)).find((p) => p?.status === "revoked");
  const now = Date.now();
  const expiredMark = v.marksReliedOn
    .map((id) => s.allowedMarks.find((m) => m.id === id))
    .find((m) => m && (new Date(m.validUntil).getTime() < now || new Date(m.validFrom).getTime() > now));
  const separated = hasRole(s, u, c.id, "admin") && v.preparedBy !== u.id && approval?.actorId !== u.id;
  const checks: [boolean, string][] = [
    [v.status === "approved", GATE_MESSAGES[1]()],
    [latest?.id === v.id, GATE_MESSAGES[2](latest?.versionNo ?? v.versionNo)],
    [v.storedSha256 === v.sha256, GATE_MESSAGES[3]()],
    [c.status === "active" && new Date(c.endsAt).getTime() >= now, GATE_MESSAGES[4](c.status, new Date(c.endsAt).getTime() < now ? sgtDay(c.endsAt) : null)],
    [!revoked, GATE_MESSAGES[5](revoked ? `${revoked.code}@${revoked.version}` : "")],
    [!expiredMark, GATE_MESSAGES[6](expiredMark?.label ?? "", expiredMark ? sgtDay(expiredMark.validUntil) : "")],
    [separated, GATE_MESSAGES[7]()],
  ];
  return checks.map(([passed, msg], i) => ({ gate: i + 1, name: GATE_NAMES[i]!, passed, failureMessage: passed ? null : msg }));
}

function buildRelease(s: MockState, u: User, v: MockVersion): ReleaseRecord {
  const asset = assetOf(s, v);
  const c = getCampaign(s, asset.campaignId);
  const approval = approvalOf(s, v)!;
  const runs = latestRuns(s, v.id);
  const bands = effectiveBands(s, v.id);
  const result = (ct: "logo" | "brand" | "mas") =>
    s.results.filter((r) => r.versionId === v.id && r.checkType === ct).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  s.seq.release += 1;
  const id = nextId(s, "rel");
  const displayId = `REL-${pad(s.seq.release, 3)}`;
  const at = nowIso();
  const packIds = [...new Set(Object.values(runs).map((r) => r.packId))];
  const slug = v.fileName.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "");
  return {
    id,
    displayId,
    versionId: v.id,
    approvalId: approval.id,
    packIds,
    sha256: v.sha256,
    releasedBy: u.id,
    releasedAt: at,
    manifest: {
      releaseId: id,
      displayId,
      campaignId: c.id,
      campaignName: c.name,
      assetDisplayId: asset.displayId,
      assetName: asset.name,
      versionNo: v.versionNo,
      fileSha256: v.sha256,
      mime: v.mime,
      sizeBytes: v.sizeBytes,
      approvalId: approval.id,
      approvalDisplayId: approval.displayId,
      approvingCheckerName: userName(s, approval.actorId),
      packsPerCheck: {
        logo: runs.logo ? packRefOf(s, runs.logo.packId) : "—",
        brand: runs.brand ? packRefOf(s, runs.brand.packId) : "—",
        mas: runs.mas ? packRefOf(s, runs.mas.packId) : "—",
      },
      modelsAndPrompts: (["logo", "brand", "mas"] as const)
        .map((ct) => result(ct))
        .filter((r) => r !== undefined)
        .map((r) => ({ checkType: r.checkType, modelId: r.modelId, promptVersion: r.promptVersion })),
      finalBands: { logo: bands.logo ?? "na", brand: bands.brand ?? "na", mas: bands.mas ?? "na", overall: bands.overall ?? "na" },
      releasedById: u.id,
      releasedByName: u.displayName,
      releasedAtUtc: at,
      releasedAtSgt: sgtStamp(at),
    },
    exportFiles: {
      releasedAssetFileName: v.fileName,
      releasedAssetUrl: `mock://exports/${id}/${slug}`,
      manifestJsonFileName: `${displayId}-manifest.json`,
      manifestJsonUrl: `mock://exports/${id}/${displayId}-manifest.json`,
      htmlSummaryFileName: `${displayId}-summary.html`,
      htmlSummaryUrl: `mock://exports/${id}/${displayId}-summary.html`,
    },
  };
}

export const releaseMock: Pick<DataAccessClient, "listReleaseCandidates" | "listReleases" | "releaseVersion" | "getReleaseDetail"> = {
  listReleases: () =>
    call((s) => {
      const u = requireUser(s);
      return s.releases
        .map((rel) => ({ rel, v: s.versions.find((x) => x.id === rel.versionId)! }))
        .map(({ rel, v }) => ({ rel, v, a: assetOf(s, v) }))
        .filter(({ a }) => isOrgAdmin(u) || hasRole(s, u, a.campaignId, "admin"))
        .sort((x, y) => y.rel.releasedAt.localeCompare(x.rel.releasedAt))
        .map(({ rel, v, a }) => ({
          id: rel.id,
          displayId: rel.displayId,
          versionId: v.id,
          versionNo: v.versionNo,
          assetId: a.id,
          assetDisplayId: a.displayId,
          assetName: a.name,
          campaignId: a.campaignId,
          campaignName: getCampaign(s, a.campaignId).name,
          releasedByName: userName(s, rel.releasedBy),
          releasedAt: rel.releasedAt,
        }));
    }),

  listReleaseCandidates: () =>
    call((s) => {
      const u = requireUser(s);
      return s.versions
        .filter((v) => v.status === "approved")
        .map((v) => ({ v, a: assetOf(s, v) }))
        .filter(({ a }) => hasRole(s, u, a.campaignId, "admin"))
        .map(({ v, a }) => {
          const c = getCampaign(s, a.campaignId);
          const approval = approvalOf(s, v);
          const gates = evaluateGates(s, u, v);
          const failing = gates.filter((g) => !g.passed);
          return {
            versionId: v.id,
            displayRef: v.displayRef,
            assetName: a.name,
            campaignId: c.id,
            campaignName: c.name,
            channel: v.channel ?? "print",
            isSuperseded: latestVersion(s, v.assetId)?.id !== v.id,
            approvalDisplayId: approval?.displayId ?? "—",
            approvingCheckerName: userName(s, approval?.actorId),
            approvedAt: approval?.createdAt ?? v.statusChangedAt,
            gates,
            canRelease: failing.length === 0,
            blockedReason: failing[0]?.failureMessage ?? null,
          };
        })
        .sort((x, y) => Number(x.isSuperseded) - Number(y.isSuperseded) || y.approvedAt.localeCompare(x.approvedAt));
    }),

  releaseVersion: (versionId, idempotencyKey) =>
    call((s) => {
      const u = requireUser(s);
      return once(s, "release", idempotencyKey, () => {
        const { version: v, campaign } = readVersion(s, u, versionId);
        const ref = { ...versionRef(s, v), fileSha256: v.sha256 };
        requireRole(s, u, campaign.id, ["admin"], "RELEASE", ref);
        const existing = s.releases.find((r) => r.versionId === v.id);
        if (existing) return existing; // two Admins at once produce one release
        const gates = evaluateGates(s, u, v);
        const failing = gates.filter((g) => !g.passed);
        if (failing.length) {
          const separation = failing.some((g) => g.gate === 7);
          const code = separation ? "SEPARATION_OF_DUTIES" : "GATE_BLOCKED";
          const requestId = newRequestId();
          record(s, u, "RELEASE_BLOCKED", {
            ...ref,
            outcome: separation ? "denied" : "blocked",
            reason: failing.map((g) => `Gate ${g.gate}: ${g.failureMessage}`).join(" "),
            requestId,
            detail: { failingGates: failing.map((g) => g.gate), errorCode: code },
          });
          throw new ApiRequestError(code, failing.length === 1 ? failing[0]!.failureMessage! : undefined, requestId, { gates });
        }
        const rel = buildRelease(s, u, v);
        s.releases.push(rel);
        v.status = "released";
        v.statusChangedAt = rel.releasedAt;
        record(s, u, "VERSION_RELEASED", { ...ref, releaseId: rel.id, packRef: rel.manifest.packsPerCheck.logo, detail: { displayId: rel.displayId } });
        notify(s, [v.preparedBy, campaign.ownerId].filter((id) => id !== u.id), {
          kind: "version_released",
          title: "Version released",
          message: NOTIFICATION_TEXT.released(v.displayRef, rel.displayId, u.displayName),
          targetUrl: `/releases/${rel.id}`,
          versionId: v.id,
          email: true,
        });
        return rel;
      });
    }, 600),

  getReleaseDetail: (releaseId) =>
    call((s) => {
      const u = requireUser(s);
      const rel = s.releases.find((r) => r.id === releaseId);
      if (!rel) fail("NOT_FOUND");
      const v = s.versions.find((x) => x.id === rel.versionId)!;
      requireCampaignRead(s, u, assetOf(s, v).campaignId);
      return rel;
    }),
};
