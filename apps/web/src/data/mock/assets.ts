// Owner: M1 (Ownership.md). Prototype stand-in for the asset and version routes (FR-ASSET-01 … 09,
// SCR-07 … 09, SCR-11). Guards follow SRS.md §2.2 and ADR-043 (latest / superseded, one version in flight).
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type {
  AssetVersion,
  Claim,
  ClaimDiff,
  FindingDiff,
  User,
  VersionComparisonResponse,
  VersionDetailResponse,
} from "@bcai/contracts";
import { UPLOAD_LIMITS } from "@bcai/contracts";
import { CHECK_ORDER, NOTIFICATION_TEXT } from "../../lib/copy";
import type { MockState, MockVersion } from "./db";
import {
  call,
  effectiveBands,
  fail,
  getCampaign,
  hasRole,
  inFlight,
  isLatest,
  isSuperseded,
  latestVersion,
  membersWithRole,
  nextId,
  notify,
  nowIso,
  once,
  pad,
  readVersion,
  record,
  requireActiveCampaign,
  requireCampaignRead,
  requireRole,
  requireUser,
  userName,
  versionRef,
  versionUrl,
  visibleEvents,
} from "./core";
import { fileUrlFor } from "./files";
import { startRuns } from "./scoring-sim";

/** The plain contract shape of a stored version (drops what only the fake server knows). */
export function publicVersion(v: MockVersion): AssetVersion {
  const { filePlaceholderUrl: _f, storedSha256: _s, marksReliedOn: _m, ...rest } = v;
  return rest;
}

export function versionDetail(s: MockState, u: User, versionId: string): VersionDetailResponse {
  const { version, asset, campaign } = readVersion(s, u, versionId);
  const results = s.results.filter((r) => r.versionId === versionId);
  const resultIds = new Set(results.map((r) => r.id));
  const history = visibleEvents(
    s,
    u,
    campaign.id,
    s.auditEvents.filter((e) => e.versionId === versionId),
  );
  return {
    campaign,
    asset,
    version: publicVersion(version),
    preparerName: userName(s, version.preparedBy),
    isLatest: isLatest(s, version),
    isSuperseded: isSuperseded(s, version),
    claims: s.claims.filter((c) => c.versionId === versionId),
    runs: s.runs.filter((r) => r.versionId === versionId).sort((a, b) => a.round - b.round || CHECK_ORDER.indexOf(a.checkType) - CHECK_ORDER.indexOf(b.checkType)),
    results,
    findings: s.findings.filter((f) => resultIds.has(f.resultId)),
    decisions: s.decisions.filter((d) => d.versionId === versionId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    effectiveBands: effectiveBands(s, versionId),
    historyPreview: history.slice(-5).reverse(),
    // As the API: every pack the runs used, revoked ones included, and the release (bug report items 12 and 2).
    packs: [...new Set(s.runs.filter((r) => r.versionId === versionId).map((r) => r.packId))]
      .flatMap((id) => s.rulePacks.filter((p) => p.id === id))
      .map(({ id, code, version: v, status }) => ({ id, code, version: v, status })),
    releaseId: s.releases.find((r) => r.versionId === versionId)?.id ?? null,
  };
}

/** Preparer only, draft only (FR-ASSET-02, 03). */
function requireEditableDraft(s: MockState, u: User, versionId: string, action: string) {
  const ctx = readVersion(s, u, versionId);
  requireRole(s, u, ctx.campaign.id, ["maker"], action, versionRef(s, ctx.version));
  if (ctx.version.preparedBy !== u.id) fail("FORBIDDEN", "Only the preparer can edit this version.");
  if (ctx.version.status !== "draft") fail("INVALID_TRANSITION", "The submission record is locked after Submit.");
  return ctx;
}

function claimInput(input: Partial<Claim>): void {
  if (input.text !== undefined && !input.text.trim()) fail("VALIDATION_FAILED", "Enter the claim text.");
  if (input.sourceRef !== undefined && !input.sourceRef.trim()) fail("VALIDATION_FAILED", "A claim needs a source reference.");
}

function newVersionBlock(s: MockState, u: User, assetId: string): string | null {
  const a = s.assets.find((x) => x.id === assetId)!;
  const c = getCampaign(s, a.campaignId);
  if (!hasRole(s, u, c.id, "maker")) return "Only a Maker of this campaign can upload a version.";
  if (c.status === "locked") return "Campaign is locked — new versions disabled";
  if (c.status === "archived") return "Campaign is archived";
  if (new Date(c.endsAt).getTime() < Date.now()) return "Campaign has ended";
  const busy = inFlight(s, assetId);
  if (busy) return `${busy.displayRef} is still ${busy.status.replace("_", " ")}; finish or discard it first.`;
  return null;
}

function claimDiffs(prev: Claim[], cur: Claim[]): ClaimDiff[] {
  const out: ClaimDiff[] = [];
  const used = new Set<string>();
  for (const c of cur) {
    const p = prev.find((x) => !used.has(x.id) && (x.sourceRef === c.sourceRef || x.text === c.text));
    if (p) {
      used.add(p.id);
      out.push({ status: p.text === c.text ? "unchanged" : "changed", displayId: c.displayId, previousText: p.text, currentText: c.text });
    } else out.push({ status: "added", displayId: c.displayId, previousText: null, currentText: c.text });
  }
  for (const p of prev.filter((x) => !used.has(x.id))) out.push({ status: "removed", displayId: p.displayId, previousText: p.text, currentText: null });
  return out;
}

function findingDiffs(prev: VersionDetailResponse, cur: VersionDetailResponse): FindingDiff[] {
  const key = (d: VersionDetailResponse, fId: string) => {
    const f = d.findings.find((x) => x.id === fId)!;
    const r = d.results.find((x) => x.id === f.resultId)!;
    return { k: `${r.checkType}|${f.ruleCode ?? f.kind}`, checkType: r.checkType, ruleCode: f.ruleCode ?? f.kind, summary: f.evidence };
  };
  const p = prev.findings.map((f) => key(prev, f.id));
  const c = cur.findings.map((f) => key(cur, f.id));
  return [
    ...c.map((x) => ({ status: p.some((y) => y.k === x.k) ? ("unchanged" as const) : ("new" as const), checkType: x.checkType, ruleCode: x.ruleCode, summary: x.summary })),
    ...p.filter((x) => !c.some((y) => y.k === x.k)).map((x) => ({ status: "resolved" as const, checkType: x.checkType, ruleCode: x.ruleCode, summary: x.summary })),
  ];
}

export const assetsMock: Pick<
  DataAccessClient,
  | "createAsset"
  | "getAssetWithVersions"
  | "uploadVersion"
  | "getVersionDetail"
  | "getVersionFileUrl"
  | "updateSubmissionRecord"
  | "addClaim"
  | "updateClaim"
  | "deleteClaim"
  | "submitVersion"
  | "discardDraft"
  | "getVersionComparison"
> = {
  createAsset: (campaignId, { name }) =>
    call((s) => {
      const u = requireUser(s);
      requireRole(s, u, campaignId, ["maker"], "ASSET_CREATE");
      requireActiveCampaign(getCampaign(s, campaignId));
      if (!name.trim()) fail("VALIDATION_FAILED", "Enter an asset name.");
      s.seq.asset += 1;
      const a = {
        id: nextId(s, "ast"),
        displayId: `AS-${s.seq.asset}`,
        campaignId,
        name: name.trim(),
        createdBy: u.id,
        versionCounter: 0,
        createdAt: nowIso(),
      };
      s.assets.push(a);
      record(s, u, "ASSET_CREATED", { campaignId, assetId: a.id, displayRef: a.displayId, detail: { name: a.name } });
      return a;
    }),

  getAssetWithVersions: (campaignId, assetId) =>
    call((s) => {
      const u = requireUser(s);
      const campaign = requireCampaignRead(s, u, campaignId);
      const asset = s.assets.find((a) => a.id === assetId && a.campaignId === campaignId);
      if (!asset) fail("NOT_FOUND");
      const versions = s.versions
        .filter((v) => v.assetId === assetId)
        .sort((a, b) => b.versionNo - a.versionNo)
        .map((v) => ({ version: publicVersion(v), preparerName: userName(s, v.preparedBy), isLatest: isLatest(s, v), isSuperseded: isSuperseded(s, v) }));
      const reason = newVersionBlock(s, u, assetId);
      return { asset, campaign, versions, canCreateNewVersion: reason === null, newVersionBlockedReason: reason };
    }),

  uploadVersion: (assetId, input) =>
    call((s) => {
      const u = requireUser(s);
      const asset = s.assets.find((a) => a.id === assetId);
      if (!asset) fail("NOT_FOUND");
      return once(s, "upload", input.idempotencyKey, () => {
        requireRole(s, u, asset.campaignId, ["maker"], "VERSION_UPLOAD", { assetId, displayRef: asset.displayId });
        requireActiveCampaign(getCampaign(s, asset.campaignId));
        if (!["image/png", "image/jpeg", "application/pdf"].includes(input.mime)) fail("FILE_TYPE");
        if (input.sizeBytes > UPLOAD_LIMITS.assetBytes) fail("FILE_TOO_LARGE");
        if (input.pageCount > UPLOAD_LIMITS.assetPages) fail("TOO_MANY_PAGES");
        if (!/^[a-f0-9]{64}$/.test(input.sha256)) fail("HASH_MISMATCH");
        const busy = inFlight(s, assetId);
        if (busy) fail("VERSION_IN_FLIGHT", undefined, { versionId: busy.id, displayRef: busy.displayRef });
        const prevLatest = latestVersion(s, assetId);
        asset.versionCounter += 1;
        const at = nowIso();
        const v: MockVersion = {
          id: nextId(s, "ver"),
          assetId,
          displayRef: `${asset.displayId} v${asset.versionCounter}`,
          versionNo: asset.versionCounter,
          status: "draft",
          fileName: input.fileName,
          sha256: input.sha256,
          mime: input.mime,
          sizeBytes: input.sizeBytes,
          pageCount: input.pageCount,
          preparedBy: u.id,
          createdAt: at,
          // A new version starts from the previous record; the Maker confirms or changes it.
          channel: prevLatest?.channel ?? null,
          intent: prevLatest?.intent ?? null,
          market: "SG",
          caption: prevLatest?.caption ?? null,
          landingUrl: prevLatest?.landingUrl ?? null,
          submittedAt: null,
          escalated: false,
          overallBand: null,
          statusChangedAt: at,
          filePlaceholderUrl: `upload://${input.sha256}`,
          storedSha256: input.sha256,
          marksReliedOn: [],
        };
        s.versions.push(v);
        record(s, u, "VERSION_UPLOADED", { ...versionRef(s, v), fileSha256: v.sha256, detail: { fileName: v.fileName, sizeBytes: v.sizeBytes, pageCount: v.pageCount } });
        if (prevLatest?.status === "approved") {
          record(s, u, "APPROVAL_SUPERSEDED", { ...versionRef(s, prevLatest), detail: { supersededBy: v.id } });
          notify(s, membersWithRole(s, asset.campaignId, "admin"), {
            kind: "approval_superseded",
            title: "Approval superseded",
            message: NOTIFICATION_TEXT.superseded(asset.displayId, prevLatest.versionNo, v.versionNo),
            targetUrl: versionUrl(s, prevLatest),
            versionId: prevLatest.id,
            email: false,
          });
        }
        return publicVersion(v);
      });
    }, 700),

  getVersionDetail: (versionId) =>
    call((s) => {
      const u = requireUser(s);
      return versionDetail(s, u, versionId);
    }),

  getVersionFileUrl: async (versionId, kind = "inline") => {
    const v = await call((s) => {
      const u = requireUser(s);
      const ctx = readVersion(s, u, versionId);
      if (kind === "attachment") record(s, u, "FILE_DOWNLOADED", versionRef(s, ctx.version));
      return ctx.version;
    }, 80);
    return { url: await fileUrlFor(v), expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString() };
  },

  updateSubmissionRecord: (versionId, input) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v } = requireEditableDraft(s, u, versionId, "SUBMISSION_UPDATE");
      const caption = input.caption?.trim() || null;
      const landingUrl = input.landingUrl?.trim() || null;
      if (caption && caption.length > 2200) fail("VALIDATION_FAILED", "Caption must be 2,200 characters or fewer.");
      if (landingUrl && !/^https:\/\/[^\s]+\.[^\s]+/.test(landingUrl)) fail("VALIDATION_FAILED", "The landing link must start with https://.");
      const next = { channel: input.channel, intent: input.intent, caption, landingUrl };
      const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => v[k] !== next[k]);
      Object.assign(v, next);
      if (changed.length) record(s, u, "SUBMISSION_UPDATED", { ...versionRef(s, v), detail: { fields: changed } });
      return publicVersion(v);
    }),

  addClaim: (versionId, input) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v } = requireEditableDraft(s, u, versionId, "CLAIM_ADD");
      claimInput({ text: input.text, sourceRef: input.sourceRef });
      s.seq.claim += 1;
      const claim: Claim = {
        id: nextId(s, "clm"),
        displayId: `CLM-${pad(s.seq.claim, 3)}`,
        versionId,
        text: input.text.trim(),
        sourceRef: input.sourceRef.trim(),
        sourceFileName: input.sourceFileName ?? null,
        limits: input.limits?.trim() || null,
        validUntil: input.validUntil ?? null,
        location: input.location?.trim() || null,
      };
      s.claims.push(claim);
      record(s, u, "CLAIM_ADDED", { ...versionRef(s, v), detail: { claimId: claim.displayId } });
      return claim;
    }),

  updateClaim: (versionId, claimId, input) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v } = requireEditableDraft(s, u, versionId, "CLAIM_UPDATE");
      const claim = s.claims.find((c) => c.id === claimId && c.versionId === versionId);
      if (!claim) fail("NOT_FOUND");
      claimInput(input);
      Object.assign(claim, input);
      record(s, u, "CLAIM_UPDATED", { ...versionRef(s, v), detail: { claimId: claim.displayId } });
      return claim;
    }),

  deleteClaim: (versionId, claimId) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v } = requireEditableDraft(s, u, versionId, "CLAIM_REMOVE");
      const i = s.claims.findIndex((c) => c.id === claimId && c.versionId === versionId);
      if (i < 0) fail("NOT_FOUND");
      const [claim] = s.claims.splice(i, 1);
      record(s, u, "CLAIM_REMOVED", { ...versionRef(s, v), detail: { claimId: claim!.displayId } });
    }),

  submitVersion: (versionId, idempotencyKey) =>
    call((s) => {
      const u = requireUser(s);
      return once(s, "submit", idempotencyKey, () => {
        const { version: v, campaign } = requireEditableDraft(s, u, versionId, "VERSION_SUBMIT");
        if (!isLatest(s, v)) fail("INVALID_TRANSITION", "Only the latest version can be submitted.");
        requireActiveCampaign(campaign);
        if (!v.channel || !v.intent) fail("VALIDATION_FAILED", "Choose the channel and the intent before submitting.");
        const mapping = s.campaignPacks.find((m) => m.campaignId === campaign.id && m.channel === v.channel);
        const pack = mapping && s.rulePacks.find((p) => p.id === mapping.packId && p.status === "published");
        if (!pack) fail("NO_PACK_FOR_CHANNEL");
        v.status = "scoring";
        v.submittedAt = nowIso();
        v.statusChangedAt = v.submittedAt;
        startRuns(s, v, pack.id, ["logo", "brand", "mas"], 1);
        record(s, u, "VERSION_SUBMITTED", { ...versionRef(s, v), fileSha256: v.sha256, packRef: `${pack.code}@${pack.version}` });
        return publicVersion(v);
      });
    }, 350),

  discardDraft: (versionId, reason) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v, campaign } = readVersion(s, u, versionId);
      requireRole(s, u, campaign.id, ["maker", "admin"], "VERSION_DISCARD", versionRef(s, v));
      if (!hasRole(s, u, campaign.id, "admin") && v.preparedBy !== u.id) fail("FORBIDDEN", "Only the preparer or a campaign Admin can discard this draft.");
      if (v.status !== "draft") fail("INVALID_TRANSITION");
      v.status = "discarded";
      v.statusChangedAt = nowIso();
      record(s, u, "VERSION_DISCARDED", { ...versionRef(s, v), reason: reason?.trim() || null });
      return publicVersion(v);
    }),

  getVersionComparison: (versionId) =>
    call((s) => {
      const u = requireUser(s);
      const { version: v } = readVersion(s, u, versionId);
      const earlier = s.versions.filter((x) => x.assetId === v.assetId && x.versionNo < v.versionNo).sort((a, b) => b.versionNo - a.versionNo);
      const prev = earlier.find((x) => x.status !== "discarded" && x.status !== "draft") ?? earlier[0];
      if (!prev) fail("NOT_FOUND", "This is the first version; there is nothing to compare with.");
      const previous = versionDetail(s, u, prev.id);
      const current = versionDetail(s, u, v.id);
      const fields = ["channel", "intent", "caption", "landingUrl"] as const;
      const metadataChanges = fields
        .filter((f) => (prev[f] ?? null) !== (v[f] ?? null))
        .map((f) => ({ field: f, previousValue: prev[f] ?? null, currentValue: v[f] ?? null }));
      const score = (d: VersionDetailResponse, ct: (typeof CHECK_ORDER)[number]) =>
        d.results.filter((r) => r.checkType === ct).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.finalScore ?? null;
      const res: VersionComparisonResponse = {
        previous,
        current,
        metadataChanges,
        claimDiffs: claimDiffs(previous.claims, current.claims),
        scoreDiffs: CHECK_ORDER.map((ct) => ({
          checkType: ct,
          previousBand: previous.effectiveBands[ct],
          currentBand: current.effectiveBands[ct],
          previousScore: score(previous, ct),
          currentScore: score(current, ct),
        })),
        findingDiffs: findingDiffs(previous, current),
        channelMatched: prev.channel && prev.channel === v.channel ? v.channel : null,
      };
      return res;
    }),
};

