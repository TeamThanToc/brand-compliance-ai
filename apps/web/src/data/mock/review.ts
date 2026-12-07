// Owner: M3 (Ownership.md). Prototype stand-in for the review routes (FR-REVIEW-01 … 10, FR-REL-07,
// SCR-12 … 14, SCR-23): queue, decisions with their guards, escalations, override rate.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { Band, CheckType, Decision, DecisionKind, OverrideRateRow, ReviewQueueItem, TopOverriddenRule, User } from "@bcai/contracts";
import { DISABLED, NOTIFICATION_TEXT } from "../../lib/copy";
import { approvalBlockers, overrideTargets } from "../../lib/review-rules";
import type { MockState, MockVersion } from "./db";
import {
  call,
  deny,
  effectiveBands,
  fail,
  getCampaign,
  hasRole,
  isOrgAdmin,
  latestRuns,
  membersWithRole,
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
  rolesIn,
  userName,
  versionRef,
  versionUrl,
} from "./core";
import { versionDetail } from "./assets";
import { packRefOf } from "./scoring-sim";

const BAND_ORDER: Record<Band, number> = { fail: 0, review: 1, pass: 2, na: 3 };

const ACTION: Record<DecisionKind, string> = {
  approve: "VERSION_APPROVED",
  reject: "VERSION_REJECTED",
  override: "CHECK_OVERRIDDEN",
  escalate: "VERSION_ESCALATED",
  resolve_escalation: "ESCALATION_RESOLVED",
  confirm_na: "NA_CONFIRMED",
};

function addDecision(s: MockState, u: User, v: MockVersion, d: Omit<Decision, "id" | "displayId" | "versionId" | "actorId" | "createdAt">): Decision {
  const approve = d.kind === "approve";
  if (approve) s.seq.approval += 1;
  else s.seq.decision += 1;
  const decision: Decision = {
    id: nextId(s, approve ? "apr" : "dec"),
    displayId: approve ? `APR-${pad(s.seq.approval, 3)}` : `DEC-${pad(s.seq.decision, 3)}`,
    versionId: v.id,
    actorId: u.id,
    createdAt: nowIso(),
    ...d,
  };
  s.decisions.push(decision);
  return decision;
}

function setStatus(v: MockVersion, status: MockVersion["status"]) {
  v.status = status;
  v.statusChangedAt = nowIso();
}

export const reviewMock: Pick<DataAccessClient, "listReviewQueue" | "submitDecision" | "listEscalations" | "getOverrideRateAnalytics"> = {
  listReviewQueue: (filters) =>
    call((s) => {
      const u = requireUser(s);
      const items: ReviewQueueItem[] = [];
      for (const v of s.versions.filter((x) => x.status === "in_review" && x.preparedBy !== u.id)) {
        const a = s.assets.find((x) => x.id === v.assetId)!;
        if (!rolesIn(s, a.campaignId, u.id).includes("checker")) continue;
        const c = getCampaign(s, a.campaignId);
        const b = effectiveBands(s, v.id);
        items.push({
          versionId: v.id,
          displayRef: v.displayRef,
          assetId: a.id,
          assetName: a.name,
          campaignId: c.id,
          campaignName: c.name,
          reviewDeadline: c.reviewDeadline,
          channel: v.channel ?? "social",
          overallBand: b.overall ?? "na",
          checkBands: { logo: b.logo ?? "na", brand: b.brand ?? "na", mas: b.mas ?? "na" },
          escalated: v.escalated,
          inReviewSince: v.statusChangedAt,
        });
      }
      return items
        .filter((i) => !filters?.campaignId || i.campaignId === filters.campaignId)
        .filter((i) => !filters?.channel || i.channel === filters.channel)
        .filter((i) => !filters?.band || i.overallBand === filters.band)
        .filter((i) => !filters?.escalatedOnly || i.escalated)
        .sort(
          (x, y) =>
            (x.reviewDeadline ?? "9999").localeCompare(y.reviewDeadline ?? "9999") ||
            BAND_ORDER[x.overallBand] - BAND_ORDER[y.overallBand] ||
            x.inReviewSince.localeCompare(y.inReviewSince),
        );
    }),

  submitDecision: (versionId, input) =>
    call((s) => {
      const u = requireUser(s);
      return once(s, "decision", input.idempotencyKey, () => {
        const { version: v, asset, campaign } = readVersion(s, u, versionId);
        const ref = { ...versionRef(s, v), fileSha256: v.sha256 };
        const adminReject = input.kind === "reject" && v.status === "approved";
        const role: "admin" | "checker" = input.kind === "resolve_escalation" || adminReject ? "admin" : "checker";
        requireRole(s, u, campaign.id, [role], ACTION[input.kind], ref);
        if (v.preparedBy === u.id) deny(s, u, ACTION[input.kind], "SEPARATION_OF_DUTIES", DISABLED.preparedThis, ref);
        if (v.status !== input.expectedStatus) fail("STALE_VERSION");
        if (v.status === "released") fail("INVALID_TRANSITION");
        if (!adminReject && v.status !== "in_review") fail("INVALID_TRANSITION");

        const comment = input.comment?.trim() || null;
        const base = {
          kind: input.kind,
          actorRole: role,
          checkType: null as CheckType | null,
          fromBand: null as Band | null,
          toBand: null as Band | null,
          comment,
          evidenceFileName: null as string | null,
          tickedManualFindingIds: [] as string[],
          idempotencyKey: input.idempotencyKey,
        };
        const bands = effectiveBands(s, v.id);
        let decision: Decision;

        switch (input.kind) {
          case "approve": {
            const detail = versionDetail(s, u, v.id);
            const blockers = approvalBlockers(detail, new Set(input.tickedManualFindingIds ?? []));
            if (blockers.length) fail("VALIDATION_FAILED", blockers[0]!.message, { blockers });
            decision = addDecision(s, u, v, { ...base, tickedManualFindingIds: [...(input.tickedManualFindingIds ?? [])] });
            setStatus(v, "approved");
            notify(s, membersWithRole(s, campaign.id, "admin").filter((id) => id !== u.id), {
              kind: "version_approved",
              title: "Version approved",
              message: NOTIFICATION_TEXT.approved(v.displayRef, u.displayName, decision.displayId),
              targetUrl: versionUrl(s, v),
              versionId: v.id,
              email: false,
            });
            break;
          }
          case "reject": {
            if (!comment || comment.length < 10) fail("VALIDATION_FAILED", "Write a comment of at least 10 characters.");
            decision = addDecision(s, u, v, { ...base, actorRole: adminReject ? "admin" : "checker" });
            setStatus(v, "rejected");
            v.escalated = false;
            notify(s, [v.preparedBy], {
              kind: "version_rejected",
              title: adminReject ? "Approved version rejected" : "Version rejected",
              message: adminReject
                ? NOTIFICATION_TEXT.adminRejected(v.displayRef, u.displayName, comment)
                : NOTIFICATION_TEXT.rejected(v.displayRef, u.displayName, comment),
              targetUrl: versionUrl(s, v),
              versionId: v.id,
              email: true,
            });
            break;
          }
          case "override": {
            const ct = input.checkType;
            if (!ct) fail("VALIDATION_FAILED", "Choose the check to override.");
            const from = bands[ct];
            if (!input.toBand || !overrideTargets(from).includes(input.toBand)) fail("VALIDATION_FAILED", "An override moves a FAIL or REVIEW check to a better band.");
            if (!comment || comment.length < 20) fail("VALIDATION_FAILED", "Write a reason of at least 20 characters.");
            if (!input.evidenceFileName) fail("VALIDATION_FAILED", "Attach one evidence file.");
            const result = s.results.filter((r) => r.versionId === v.id && r.checkType === ct).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
            const locked = s.findings.filter(
              (f) =>
                f.resultId === result?.id &&
                f.quoteVerified &&
                (f.severity === "blocking" || f.severity === "major") &&
                s.rules.find((r) => r.id === f.ruleId)?.overridable === false,
            );
            if (locked.length) fail("NOT_OVERRIDABLE", undefined, { ruleCodes: locked.map((f) => f.ruleCode) });
            decision = addDecision(s, u, v, { ...base, checkType: ct, fromBand: from, toBand: input.toBand, evidenceFileName: input.evidenceFileName });
            v.overallBand = effectiveBands(s, v.id).overall;
            break;
          }
          case "escalate": {
            if (!comment) fail("VALIDATION_FAILED", "Write why you are escalating.");
            if (v.escalated) fail("INVALID_TRANSITION", "The version is already escalated.");
            decision = addDecision(s, u, v, base);
            v.escalated = true;
            notify(s, membersWithRole(s, campaign.id, "admin").filter((id) => id !== u.id), {
              kind: "version_escalated",
              title: "Version escalated",
              message: NOTIFICATION_TEXT.escalated(v.displayRef, u.displayName),
              targetUrl: versionUrl(s, v, "/review"),
              versionId: v.id,
              email: true,
            });
            break;
          }
          case "resolve_escalation": {
            if (!v.escalated) fail("INVALID_TRANSITION", "The version is not escalated.");
            if (!comment) fail("VALIDATION_FAILED", "Write the answer to the escalation.");
            const esc = s.decisions.filter((d) => d.versionId === v.id && d.kind === "escalate").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
            decision = addDecision(s, u, v, { ...base, actorRole: "admin" });
            v.escalated = false;
            if (esc)
              notify(s, [esc.actorId], {
                kind: "escalation_resolved",
                title: "Escalation resolved",
                message: NOTIFICATION_TEXT.resolved(v.displayRef, u.displayName),
                targetUrl: versionUrl(s, v, "/review"),
                versionId: v.id,
                email: false,
              });
            break;
          }
          case "confirm_na": {
            const ct = input.checkType;
            if (!ct || bands[ct] !== "na") fail("VALIDATION_FAILED", "Only an N/A check can be confirmed.");
            if (s.decisions.some((d) => d.versionId === v.id && d.kind === "confirm_na" && d.checkType === ct)) fail("INVALID_TRANSITION", "N/A is already confirmed.");
            decision = addDecision(s, u, v, { ...base, checkType: ct, fromBand: "na", toBand: "na" });
            break;
          }
        }
        record(s, u, ACTION[input.kind], {
          ...ref,
          decisionId: decision.id,
          reason: comment,
          detail: { displayId: decision.displayId, checkType: decision.checkType, fromBand: decision.fromBand, toBand: decision.toBand, assetName: asset.name },
        });
        return decision;
      });
    }, 380),

  listEscalations: () =>
    call((s) => {
      const u = requireUser(s);
      return s.versions
        .filter((v) => v.escalated)
        .map((v) => ({ v, a: s.assets.find((x) => x.id === v.assetId)! }))
        .filter(({ a }) => hasRole(s, u, a.campaignId, "admin"))
        .map(({ v, a }) => {
          const d = s.decisions.filter((x) => x.versionId === v.id && x.kind === "escalate").sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
          const c = getCampaign(s, a.campaignId);
          return {
            versionId: v.id,
            displayRef: v.displayRef,
            campaignId: c.id,
            campaignName: c.name,
            escalatedById: d?.actorId ?? "",
            escalatedByName: userName(s, d?.actorId),
            comment: d?.comment ?? "",
            escalatedAt: d?.createdAt ?? v.statusChangedAt,
          };
        })
        .sort((x, y) => x.escalatedAt.localeCompare(y.escalatedAt));
    }),

  getOverrideRateAnalytics: (filters) =>
    call((s) => {
      const u = requireUser(s);
      if (filters?.campaignId) {
        requireCampaignRead(s, u, filters.campaignId);
        if (!isOrgAdmin(u)) requireRole(s, u, filters.campaignId, ["admin"], "OVERRIDE_RATE_VIEW");
      }
      const campaigns = s.campaigns
        .filter((c) => (filters?.campaignId ? c.id === filters.campaignId : isOrgAdmin(u) || hasRole(s, u, c.id, "admin")))
        .map((c) => c.id);
      if (!campaigns.length) fail("FORBIDDEN");
      const since = filters?.days ? Date.now() - filters.days * 86400000 : 0;
      const versions = s.versions.filter((v) => campaigns.includes(s.assets.find((a) => a.id === v.assetId)!.campaignId));
      const rows = new Map<string, OverrideRateRow>();
      const top = new Map<string, TopOverriddenRule>();
      for (const v of versions) {
        const decisions = s.decisions.filter((d) => d.versionId === v.id && new Date(d.createdAt).getTime() >= since);
        if (!decisions.length) continue;
        const runs = latestRuns(s, v.id);
        for (const ct of ["logo", "brand", "mas"] as CheckType[]) {
          const run = runs[ct];
          const result = s.results.filter((r) => r.versionId === v.id && r.checkType === ct).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
          if (!run || !result) continue;
          const [packCode, packVersion] = packRefOf(s, run.packId).split("@") as [string, string];
          const key = `${ct}|${result.promptVersion}|${packCode}|${packVersion}`;
          const row = rows.get(key) ?? { checkType: ct, promptVersion: result.promptVersion, packCode, packVersion, reviewedCount: 0, overrideCount: 0, overrideRatePercent: 0 };
          row.reviewedCount += 1;
          const overrides = decisions.filter((d) => d.kind === "override" && d.checkType === ct);
          row.overrideCount += overrides.length ? 1 : 0;
          rows.set(key, row);
          for (const d of overrides)
            for (const f of s.findings.filter((x) => x.resultId === result.id && x.ruleCode)) {
              const rule = s.rules.find((r) => r.id === f.ruleId);
              const t = top.get(f.ruleCode!) ?? { ruleCode: f.ruleCode!, ruleTitle: rule?.title ?? f.ruleCode!, overrideCount: 0, decisionRefs: [] };
              if (t.decisionRefs.some((x) => x.decisionId === d.id)) continue;
              t.overrideCount += 1;
              t.decisionRefs.push({ decisionId: d.id, displayId: d.displayId, versionId: v.id, displayRef: v.displayRef });
              top.set(f.ruleCode!, t);
            }
        }
      }
      for (const r of rows.values()) r.overrideRatePercent = r.reviewedCount ? Math.round((r.overrideCount / r.reviewedCount) * 1000) / 10 : 0;
      return {
        rows: [...rows.values()].sort((a, b) => a.checkType.localeCompare(b.checkType) || b.overrideRatePercent - a.overrideRatePercent),
        topRules: [...top.values()].sort((a, b) => b.overrideCount - a.overrideCount).slice(0, 10),
      };
    }),
};
