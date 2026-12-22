import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  AiUsageStatusResponseSchema,
  AllowedMarkSchema,
  AssetSchema,
  AssetVersionSchema,
  AuditEventSchema,
  CampaignMembershipSchema,
  CampaignPackMappingSchema,
  CampaignSchema,
  CheckResultSchema,
  CheckRunSchema,
  ClaimSchema,
  DecisionSchema,
  FindingSchema,
  GuidelineSchema,
  InvitationSchema,
  NotificationSchema,
  PasswordResetTokenSchema,
  ReleaseRecordSchema,
  RulePackSchema,
  RuleSchema,
  UserSchema,
  type Band,
  type CheckType,
} from "@bcai/contracts";

const here = path.dirname(fileURLToPath(import.meta.url));
const readJson = (name: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(here, "data", name), "utf8"));

const errors: string[] = [];
const fail = (msg: string) => errors.push(msg);

function parseArray<T extends z.ZodTypeAny>(file: string, schema: T): z.infer<T>[] {
  const res = z.array(schema).safeParse(readJson(file));
  if (!res.success) {
    fail(`${file}: schema error — ${res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    return [];
  }
  return res.data;
}

function parseObj<T extends z.ZodTypeAny>(file: string, schema: T): z.infer<T> | null {
  const res = schema.safeParse(readJson(file));
  if (!res.success) {
    fail(`${file}: schema error — ${res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    return null;
  }
  return res.data;
}

// 1. Schema validation
const users = parseArray("users.json", UserSchema);
const memberships = parseArray("memberships.json", CampaignMembershipSchema);
const campaigns = parseArray("campaigns.json", CampaignSchema);
const invitations = parseArray("invitations.json", InvitationSchema);
const passwordResets = parseArray("password-resets.json", PasswordResetTokenSchema);
const allowedMarks = parseArray("allowed-marks.json", AllowedMarkSchema);
const guidelines = parseArray("guidelines.json", GuidelineSchema);
const rules = parseArray("rules.json", RuleSchema);
const rulePacks = parseArray("rule-packs.json", RulePackSchema);
const campaignPacks = parseArray("campaign-packs.json", CampaignPackMappingSchema);
const assets = parseArray("assets.json", AssetSchema);
const versions = parseArray("versions.json", AssetVersionSchema);
const claims = parseArray("claims.json", ClaimSchema);
const runs = parseArray("runs.json", CheckRunSchema);
const results = parseArray("results.json", CheckResultSchema);
const findings = parseArray("findings.json", FindingSchema);
const decisions = parseArray("decisions.json", DecisionSchema);
const releases = parseArray("releases.json", ReleaseRecordSchema);
const auditEvents = parseArray("audit-events.json", AuditEventSchema);
const notifications = parseArray("notifications.json", NotificationSchema);
const aiUsage = parseObj("ai-usage.json", AiUsageStatusResponseSchema);

// Maps for reference checks
const userMap = new Map(users.map((u) => [u.id, u]));
const campaignMap = new Map(campaigns.map((c) => [c.id, c]));
const guidelineMap = new Map(guidelines.map((g) => [g.id, g]));
const ruleMap = new Map(rules.map((r) => [r.id, r]));
const packMap = new Map(rulePacks.map((p) => [p.id, p]));
const assetMap = new Map(assets.map((a) => [a.id, a]));
const versionMap = new Map(versions.map((v) => [v.id, v]));
const runMap = new Map(runs.map((r) => [r.id, r]));
const resultMap = new Map(results.map((r) => [r.id, r]));
const decisionMap = new Map(decisions.map((d) => [d.id, d]));
const releaseMap = new Map(releases.map((r) => [r.id, r]));

// 2. Referential integrity + 10. Email domain checks
for (const u of users) {
  if (!u.email.endsWith("@example.com")) fail(`User ${u.id} email must end with @example.com`);
}
for (const inv of invitations) {
  if (!inv.email.endsWith("@example.com")) fail(`Invitation ${inv.id} email must end with @example.com`);
  if (!campaignMap.has(inv.campaignId)) fail(`Invitation ${inv.id} references unknown campaign ${inv.campaignId}`);
  if (!userMap.has(inv.createdBy)) fail(`Invitation ${inv.id} references unknown creator ${inv.createdBy}`);
}
for (const rst of passwordResets) {
  if (!userMap.has(rst.userId)) fail(`Reset ${rst.id} references unknown user ${rst.userId}`);
  if (!userMap.has(rst.issuedBy)) fail(`Reset ${rst.id} references unknown issuer ${rst.issuedBy}`);
}
for (const m of memberships) {
  if (!campaignMap.has(m.campaignId)) fail(`Membership references unknown campaign ${m.campaignId}`);
  if (!userMap.has(m.userId)) fail(`Membership references unknown user ${m.userId}`);
  if (!userMap.has(m.grantedBy)) fail(`Membership references unknown grantedBy ${m.grantedBy}`);
}
for (const c of campaigns) {
  if (!userMap.has(c.ownerId)) fail(`Campaign ${c.id} unknown ownerId ${c.ownerId}`);
  if (!userMap.has(c.createdBy)) fail(`Campaign ${c.id} unknown createdBy ${c.createdBy}`);
}
for (const mk of allowedMarks) {
  if (!campaignMap.has(mk.campaignId)) fail(`AllowedMark ${mk.id} unknown campaign ${mk.campaignId}`);
  if (!userMap.has(mk.addedBy)) fail(`AllowedMark ${mk.id} unknown addedBy ${mk.addedBy}`);
}
for (const g of guidelines) {
  if (!userMap.has(g.createdBy)) fail(`Guideline ${g.id} unknown createdBy ${g.createdBy}`);
}
for (const r of rules) {
  if (!guidelineMap.has(r.guidelineId)) fail(`Rule ${r.id} unknown guidelineId ${r.guidelineId}`);
  if (r.approvedBy && !userMap.has(r.approvedBy)) fail(`Rule ${r.id} unknown approvedBy ${r.approvedBy}`);
}
for (const p of rulePacks) {
  for (const rid of p.ruleIds) {
    const r = ruleMap.get(rid);
    if (!r) fail(`Pack ${p.id} references unknown rule ${rid}`);
    else if (p.status === "published" && r.status !== "approved") {
      fail(`Published pack ${p.id} contains non-approved rule ${rid}`);
    }
  }
  if (p.publishedBy && !userMap.has(p.publishedBy)) fail(`Pack ${p.id} unknown publishedBy ${p.publishedBy}`);
  // Publishing writes a manifest of every rule's code and text hash (Access_and_Rules.md FR-RULE-05; bug report item 21).
  if (p.status !== "draft") {
    const expected = p.ruleIds.map((rid) => {
      const r = ruleMap.get(rid);
      return { ruleId: rid, code: r?.code, textHash: r ? createHash("sha256").update(r.standardText, "utf8").digest("hex") : undefined };
    });
    const actual = p.manifest.rules.map((e) => ({ ruleId: e.ruleId, code: e.code, textHash: e.textHash }));
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      fail(`Pack ${p.id} manifest must list all ${p.ruleIds.length} rules with their text hashes (it lists ${actual.length})`);
    }
  }
}
for (const cp of campaignPacks) {
  if (!campaignMap.has(cp.campaignId)) fail(`CampaignPack unknown campaign ${cp.campaignId}`);
  if (!packMap.has(cp.packId)) fail(`CampaignPack unknown pack ${cp.packId}`);
}
for (const a of assets) {
  if (!campaignMap.has(a.campaignId)) fail(`Asset ${a.id} unknown campaign ${a.campaignId}`);
  if (!userMap.has(a.createdBy)) fail(`Asset ${a.id} unknown createdBy ${a.createdBy}`);
}
for (const v of versions) {
  if (!assetMap.has(v.assetId)) fail(`Version ${v.id} unknown asset ${v.assetId}`);
  if (!userMap.has(v.preparedBy)) fail(`Version ${v.id} unknown preparedBy ${v.preparedBy}`);
}
for (const cl of claims) {
  if (!versionMap.has(cl.versionId)) fail(`Claim ${cl.id} unknown version ${cl.versionId}`);
}
for (const rn of runs) {
  if (!versionMap.has(rn.versionId)) fail(`Run ${rn.id} unknown version ${rn.versionId}`);
  if (!packMap.has(rn.packId)) fail(`Run ${rn.id} unknown pack ${rn.packId}`);
}
for (const res of results) {
  const run = runMap.get(res.runId);
  if (!run) fail(`Result ${res.id} unknown run ${res.runId}`);
  if (!versionMap.has(res.versionId)) fail(`Result ${res.id} unknown version ${res.versionId}`);
  if (run && run.status === "na") fail(`Result ${res.id} exists for N/A run ${run.id}`);
  if (run && run.status === "failed") fail(`Result ${res.id} exists for failed run ${run.id}`);
  if (res.reused && (!res.reusedFromResultId || !resultMap.has(res.reusedFromResultId))) {
    fail(`Reused result ${res.id} has invalid reusedFromResultId`);
  }
}
for (const f of findings) {
  if (!resultMap.has(f.resultId)) fail(`Finding ${f.id} unknown result ${f.resultId}`);
  if (f.ruleId && !ruleMap.has(f.ruleId)) fail(`Finding ${f.id} unknown ruleId ${f.ruleId}`);
}
for (const d of decisions) {
  if (!versionMap.has(d.versionId)) fail(`Decision ${d.id} unknown version ${d.versionId}`);
  if (!userMap.has(d.actorId)) fail(`Decision ${d.id} unknown actor ${d.actorId}`);
}
for (const rel of releases) {
  if (!versionMap.has(rel.versionId)) fail(`Release ${rel.id} unknown version ${rel.versionId}`);
  if (!decisionMap.has(rel.approvalId)) fail(`Release ${rel.id} unknown approvalId ${rel.approvalId}`);
  if (!userMap.has(rel.releasedBy)) fail(`Release ${rel.id} unknown releasedBy ${rel.releasedBy}`);
  for (const pid of rel.packIds) if (!packMap.has(pid)) fail(`Release ${rel.id} unknown packId ${pid}`);
}
for (const ev of auditEvents) {
  if (!userMap.has(ev.actorId)) fail(`AuditEvent ${ev.id} unknown actorId ${ev.actorId}`);
  if (ev.campaignId && !campaignMap.has(ev.campaignId)) fail(`AuditEvent ${ev.id} unknown campaignId`);
  if (ev.assetId && !assetMap.has(ev.assetId)) fail(`AuditEvent ${ev.id} unknown assetId`);
  if (ev.versionId && !versionMap.has(ev.versionId)) fail(`AuditEvent ${ev.id} unknown versionId`);
  if (ev.runId && !runMap.has(ev.runId)) fail(`AuditEvent ${ev.id} unknown runId`);
  if (ev.decisionId && !decisionMap.has(ev.decisionId)) fail(`AuditEvent ${ev.id} unknown decisionId`);
  if (ev.releaseId && !releaseMap.has(ev.releaseId)) fail(`AuditEvent ${ev.id} unknown releaseId`);
}
for (const n of notifications) {
  if (!userMap.has(n.userId)) fail(`Notification ${n.id} unknown userId ${n.userId}`);
  if (!versionMap.has(n.versionId)) fail(`Notification ${n.id} unknown versionId ${n.versionId}`);
}

// 3. Band ranges + 4. FAIL verified quote invariant
const normalizeText = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

for (const res of results) {
  const expectedBand = res.finalScore >= 71 ? "pass" : res.finalScore >= 31 ? "review" : "fail";
  if (res.band !== expectedBand) {
    fail(`Result ${res.id} band=${res.band} does not match finalScore=${res.finalScore} (expected ${expectedBand})`);
  }
  const resFindings = findings.filter((f) => f.resultId === res.id);
  const run = runMap.get(res.runId);
  const pack = run ? packMap.get(run.packId) : undefined;

  for (const f of resFindings) {
    if (f.quoteVerified) {
      if (!f.quote || normalizeText(f.quote).length < 15) {
        fail(`Finding ${f.id} quoteVerified=true but quote < 15 chars`);
      }
      const rule = f.ruleId ? ruleMap.get(f.ruleId) : undefined;
      if (!rule) {
        fail(`Finding ${f.id} quoteVerified=true without valid ruleId`);
      } else {
        if (!normalizeText(rule.standardText).includes(normalizeText(f.quote ?? ""))) {
          fail(`Finding ${f.id} quote does not match rule ${rule.code} standardText`);
        }
        if (pack && !pack.ruleIds.includes(rule.id)) {
          fail(`Finding ${f.id} cites rule ${rule.code} not included in run pack ${pack.id}`);
        }
      }
    }
  }

  if (res.band === "fail") {
    const hasBlockingVerified = resFindings.some(
      (f) => f.kind === "violation" && f.severity === "blocking" && f.quoteVerified && f.confidence >= 0.7
    );
    if (!hasBlockingVerified) {
      fail(`FAIL result ${res.id} has no verified blocking violation finding with confidence >= 0.7`);
    }
  }
}

// 5. Overall result = lowest non-N/A effective band & 6. Separation of duties & 7. Approval validity
const bandRank: Record<Band, number> = { fail: 0, review: 1, pass: 2, na: 3 };

for (const v of versions) {
  const vDecisions = decisions
    .filter((d) => d.versionId === v.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const d of vDecisions) {
    if (d.actorId === v.preparedBy) {
      fail(`Separation violation: decision ${d.id} on ${v.displayRef} made by preparer ${d.actorId}`);
    }
  }

  const vRuns = runs.filter((r) => r.versionId === v.id);
  const latestRunsByCheck = new Map<CheckType, (typeof runs)[number]>();
  for (const r of vRuns) {
    const prev = latestRunsByCheck.get(r.checkType);
    if (!prev || r.round > prev.round) latestRunsByCheck.set(r.checkType, r);
  }

  if (v.status === "in_review" || v.status === "approved" || v.status === "rejected" || v.status === "released") {
    const effectiveBands: Band[] = [];
    const latestResultIds: string[] = [];

    for (const check of ["logo", "brand", "mas"] as const) {
      const r = latestRunsByCheck.get(check);
      if (!r) {
        fail(`Settled version ${v.displayRef} missing run for ${check}`);
        continue;
      }
      if (r.status === "na") {
        effectiveBands.push("na");
        continue;
      }
      const res = results.find((x) => x.runId === r.id);
      if (!res) {
        fail(`Settled run ${r.id} (${v.displayRef}) missing result`);
        continue;
      }
      latestResultIds.push(res.id);
      let eff: Band = res.band;
      for (const d of vDecisions) {
        if (d.kind === "override" && d.checkType === check && d.toBand) eff = d.toBand;
      }
      effectiveBands.push(eff);
    }

    const nonNa = effectiveBands.filter((b) => b !== "na");
    const expectedOverall: Band | null =
      nonNa.length === 0 ? null : nonNa.reduce((min, b) => (bandRank[b] < bandRank[min] ? b : min));
    if (v.overallBand !== expectedOverall) {
      fail(`Version ${v.displayRef} overallBand=${v.overallBand} expected=${expectedOverall}`);
    }

    const approvals = vDecisions.filter((d) => d.kind === "approve");
    for (const apr of approvals) {
      if (effectiveBands.includes("fail")) {
        fail(`Approval ${apr.displayId} on ${v.displayRef} exists while an effective FAIL stands`);
      }
      for (const r of latestRunsByCheck.values()) {
        if (r.status === "na") {
          const confirmed = vDecisions.some(
            (d) => d.kind === "confirm_na" && d.checkType === r.checkType && d.createdAt <= apr.createdAt
          );
          if (!confirmed) fail(`Approval ${apr.displayId} on ${v.displayRef} without confirm_na for ${r.checkType}`);
        }
      }
      const manualFindings = findings.filter(
        (f) => latestResultIds.includes(f.resultId) && f.kind === "manual_check"
      );
      for (const mf of manualFindings) {
        if (!apr.tickedManualFindingIds.includes(mf.id)) {
          fail(`Approval ${apr.displayId} on ${v.displayRef} did not tick manual finding ${mf.id}`);
        }
      }
    }
  }
}

// 8. One version in flight + unique consecutive version numbers
for (const a of assets) {
  const aVersions = versions
    .filter((v) => v.assetId === a.id)
    .sort((x, y) => x.versionNo - y.versionNo);
  const inFlight = aVersions.filter((v) => ["draft", "scoring", "in_review"].includes(v.status));
  if (inFlight.length > 1) {
    fail(`Asset ${a.displayId} has ${inFlight.length} versions in flight (max 1)`);
  }
  if (aVersions.length !== a.versionCounter) {
    fail(`Asset ${a.displayId} versionCounter=${a.versionCounter} but has ${aVersions.length} versions`);
  }
  aVersions.forEach((v, idx) => {
    if (v.versionNo !== idx + 1) {
      fail(`Asset ${a.displayId} non-consecutive versionNo ${v.versionNo} at index ${idx + 1}`);
    }
  });
}

// 9. Release invariants + release separation of duties
for (const rel of releases) {
  const v = versionMap.get(rel.versionId);
  const apr = decisionMap.get(rel.approvalId);
  if (!v) continue;
  if (v.status !== "released") fail(`Release ${rel.displayId} targets version ${v.displayRef} with status=${v.status}`);
  if (rel.releasedBy === v.preparedBy) fail(`Release ${rel.displayId} made by preparer ${rel.releasedBy}`);
  if (apr && rel.releasedBy === apr.actorId) fail(`Release ${rel.displayId} made by approving Checker ${rel.releasedBy}`);
  if (rel.sha256 !== v.sha256 || rel.manifest.fileSha256 !== v.sha256) {
    fail(`Release ${rel.displayId} SHA-256 mismatch with version ${v.displayRef}`);
  }
  const assetVersions = versions.filter((x) => x.assetId === v.assetId && x.status !== "discarded");
  const latestNo = Math.max(...assetVersions.map((x) => x.versionNo));
  if (v.versionNo !== latestNo) {
    fail(`Release ${rel.displayId} version ${v.displayRef} is not latest non-discarded version (${latestNo})`);
  }
}

// Coverage summary check
const gatesCovered = new Set(results.flatMap((r) => r.gatesApplied));
const statusesCovered = new Set(versions.map((v) => v.status));
const notifKindsCovered = new Set(notifications.map((n) => n.kind));
const blockedGates = new Set(
  auditEvents
    .filter((e) => e.action === "RELEASE_BLOCKED")
    .flatMap((e) => (Array.isArray(e.detail.failedGates) ? e.detail.failedGates : []))
);

for (const g of ["G1", "G2", "G3", "G4", "G5", "G6", "G7"]) {
  if (!gatesCovered.has(g as never)) fail(`Coverage gap: score gate ${g} missing`);
}
for (const s of ["draft", "discarded", "scoring", "scoring_failed", "in_review", "approved", "rejected", "released"]) {
  if (!statusesCovered.has(s as never)) fail(`Coverage gap: version status ${s} missing`);
}
for (const g of [1, 2, 3, 4, 5, 6, 7]) {
  if (!blockedGates.has(g)) fail(`Coverage gap: blocked release gate ${g} missing`);
}
if (notifKindsCovered.size < 8) fail(`Coverage gap: expected 8 notification kinds, found ${notifKindsCovered.size}`);
if (!aiUsage?.quotaReached) fail("Coverage gap: AI quotaReached day missing");

if (errors.length > 0) {
  console.error("FIXTURE VALIDATION FAILED:");
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}

console.log(
  `Fixtures validated cleanly: users=${users.length}, campaigns=${campaigns.length}, assets=${assets.length}, versions=${versions.length}, runs=${runs.length}, results=${results.length}, findings=${findings.length}, decisions=${decisions.length}, releases=${releases.length}, auditEvents=${auditEvents.length}, notifications=${notifications.length}`
);
console.log(
  `Coverage OK: statuses=${statusesCovered.size}/8, scoreGates=${gatesCovered.size}/7, releaseBlockedGates=${blockedGates.size}/7, notificationKinds=${notifKindsCovered.size}/8`
);
