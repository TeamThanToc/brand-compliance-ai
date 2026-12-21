// Owner: M6 (Ownership.md). Prototype stand-in for the guideline, rule and rule pack routes
// (FR-RULE-01 … 06; SCR-20 … 22). Extraction runs a few seconds in the background: the NF-BG template
// parser (FR-RULE-02) for pages with a rule code, and a simulated model pass (FR-RULE-03) otherwise.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { Guideline, Rule } from "@bcai/contracts";
import { UPLOAD_LIMITS } from "@bcai/contracts";
import { sha256Text } from "../../lib/sha256";
import type { MockState } from "./db";
import { call, fail, nextId, nowIso, onTick, pad, record, requireOrgAdmin, requireUser } from "./core";

const EXTRACT_SECONDS = 5;
const CODE_RE = /\b(NF-[A-Z]{2}-\d{2})\b/;

const between = (text: string, start: RegExp, end?: RegExp) => {
  const m = start.exec(text);
  if (!m) return "";
  const rest = text.slice(m.index + m[0].length);
  const e = end ? end.exec(rest) : null;
  return (e ? rest.slice(0, e.index) : rest).replace(/\s+/g, " ").replace(/^[\s:–-]+/, "").trim();
};

/** NF-BG template: code line → title → Quy chuẩn → Cách kiểm → Ca kiểm thử / Ghi kết quả (FR-RULE-02). */
function templateRule(text: string): Pick<Rule, "code" | "title" | "standardText" | "howToCheck" | "testCase"> | null {
  const code = CODE_RE.exec(text)?.[1];
  if (!code) return null;
  const standardText = between(text, /QUY CHUẨN/iu, /CÁCH KIỂM/iu);
  if (!standardText) return null;
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const at = lines.findIndex((l) => l.includes(code));
  return {
    code,
    title: (lines[at + 1] ?? code).slice(0, 90),
    standardText,
    howToCheck: between(text, /CÁCH KIỂM/iu, /CA KIỂM THỬ|GHI KẾT QUẢ/iu),
    testCase: between(text, /CA KIỂM THỬ|GHI KẾT QUẢ/iu, /PROJECT I \//u),
  };
}

/** Simulated model pass: one candidate rule per page that states an obligation (FR-RULE-03). */
function modelRule(text: string): Pick<Rule, "title" | "standardText" | "howToCheck" | "testCase"> | null {
  const sentence = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.;])\s+/)
    .find((x) => x.length > 40 && x.length < 400 && /\b(must|should|shall|ensure|not)\b/i.test(x));
  if (!sentence) return null;
  return {
    title: sentence.split(/\s+/).slice(0, 7).join(" ").replace(/[,.;:]$/, ""),
    standardText: sentence.trim(),
    howToCheck: "Compare the artwork against the quoted passage.",
    testCase: "",
  };
}

function extract(s: MockState, g: Guideline, pageTexts: string[]): Rule[] {
  const rules: Rule[] = [];
  let n = 0;
  pageTexts.forEach((text, i) => {
    const t = templateRule(text);
    const m = t ? null : modelRule(text);
    if (!t && !m) return;
    n += 1;
    const code = t?.code ?? `${g.code}-${pad(n, 2)}`;
    rules.push({
      id: nextId(s, "rul"),
      guidelineId: g.id,
      code,
      title: t?.title ?? m!.title,
      standardText: t?.standardText ?? m!.standardText,
      howToCheck: t?.howToCheck ?? m!.howToCheck,
      testCase: t?.testCase ?? m!.testCase,
      page: i + 1,
      checkType: g.kind === "regulation" ? "mas" : code.startsWith("NF-LG") ? "logo" : "brand",
      appliesTo: "asset",
      channels: ["social", "web", "email", "print", "event"],
      intents: ["brand_identity", "education", "product_offer", "unclear"],
      severity: "major",
      overridable: true,
      needsManual: false,
      textMismatchFlag: false,
      status: "draft",
      approvedBy: null,
      approvedAt: null,
    });
  });
  if (rules.some((r) => !CODE_RE.test(r.code))) s.aiUsage.today.calls += 1; // the model pass counts against the cap
  return rules;
}

/** Page texts waiting for the background extraction, by guideline id (kept in memory only). */
const pending = new Map<string, string[]>();

onTick((s) => {
  for (const g of s.guidelines.filter((x) => x.ingestionStatus === "extracting")) {
    if ((Date.now() - new Date(g.createdAt).getTime()) / 1000 < EXTRACT_SECONDS) continue;
    const rules = extract(s, g, pending.get(g.id) ?? []);
    pending.delete(g.id);
    s.rules.push(...rules);
    g.ingestionStatus = rules.length ? "in_review" : "failed";
    record(s, "system", rules.length ? "GUIDELINE_EXTRACTED" : "GUIDELINE_EXTRACTION_FAILED", { detail: { guidelineId: g.id, code: g.code, rules: rules.length } });
  }
});

function draftRule(s: MockState, ruleId: string): Rule {
  const r = s.rules.find((x) => x.id === ruleId);
  if (!r) fail("NOT_FOUND");
  if (r.status !== "draft") fail("INVALID_TRANSITION", "An approved rule is frozen.");
  return r;
}

function settleGuideline(s: MockState, guidelineId: string) {
  const g = s.guidelines.find((x) => x.id === guidelineId);
  if (g && g.ingestionStatus === "in_review" && !s.rules.some((r) => r.guidelineId === g.id && r.status === "draft")) g.ingestionStatus = "approved";
}

export const rulesMock: Pick<
  DataAccessClient,
  | "listGuidelines"
  | "uploadGuideline"
  | "listGuidelineRules"
  | "updateRuleDraft"
  | "approveRule"
  | "retireRule"
  | "listRulePacks"
  | "publishRulePack"
  | "revokeRulePack"
> = {
  listGuidelines: () =>
    call((s) => {
      requireOrgAdmin(s, requireUser(s), "GUIDELINES_VIEW");
      return [...s.guidelines].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }),

  uploadGuideline: (input) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "GUIDELINE_UPLOAD");
      if (input.pageCount > UPLOAD_LIMITS.guidelinePages) fail("TOO_MANY_PAGES");
      if (!input.code.trim() || !input.title.trim() || !input.versionLabel.trim()) fail("VALIDATION_FAILED", "Code, title and version label are required.");
      const g: Guideline = {
        id: nextId(s, "gdl"),
        code: input.code.trim().toUpperCase(),
        title: input.title.trim(),
        versionLabel: input.versionLabel.trim(),
        kind: input.kind,
        language: input.language,
        fileName: input.fileName,
        pageCount: input.pageCount,
        sha256: input.sha256,
        ingestionStatus: "extracting",
        createdBy: u.id,
        createdAt: nowIso(),
      };
      s.guidelines.push(g);
      pending.set(g.id, input.pageTexts);
      record(s, u, "GUIDELINE_UPLOADED", { fileSha256: g.sha256, detail: { guidelineId: g.id, code: g.code, pages: g.pageCount } });
      return g;
    }, 600),

  listGuidelineRules: (guidelineId) =>
    call((s) => {
      requireOrgAdmin(s, requireUser(s), "RULES_VIEW");
      const guideline = s.guidelines.find((g) => g.id === guidelineId);
      if (!guideline) fail("NOT_FOUND");
      return { guideline, rules: s.rules.filter((r) => r.guidelineId === guidelineId).sort((a, b) => a.page - b.page || a.code.localeCompare(b.code)) };
    }),

  updateRuleDraft: (ruleId, input) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "RULE_EDIT");
      const r = draftRule(s, ruleId);
      if (input.standardText !== undefined && !input.standardText.trim()) fail("VALIDATION_FAILED", "The standard text cannot be empty.");
      const textChanged = input.standardText !== undefined && input.standardText !== r.standardText;
      Object.assign(r, input);
      record(s, u, textChanged ? "RULE_TEXT_CORRECTED" : "RULE_CLASSIFIED", { detail: { ruleId, code: r.code, fields: Object.keys(input) } });
      return r;
    }),

  approveRule: (ruleId, input) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "RULE_APPROVE");
      const r = draftRule(s, ruleId);
      if (input.appliesTo === "asset" && (!input.channels.length || !input.intents.length)) fail("VALIDATION_FAILED", "Choose at least one channel and one intent.");
      Object.assign(r, input, { status: "approved", approvedBy: u.id, approvedAt: nowIso() });
      record(s, u, "RULE_APPROVED", { detail: { ruleId, code: r.code, severity: r.severity, overridable: r.overridable } });
      settleGuideline(s, r.guidelineId);
      return r;
    }),

  retireRule: (ruleId) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "RULE_RETIRE");
      const r = s.rules.find((x) => x.id === ruleId);
      if (!r) fail("NOT_FOUND");
      if (r.status === "retired") fail("INVALID_TRANSITION");
      r.status = "retired";
      record(s, u, "RULE_RETIRED", { detail: { ruleId, code: r.code } });
      settleGuideline(s, r.guidelineId);
      return r;
    }),

  listRulePacks: () =>
    call((s) => {
      requireUser(s);
      return [...s.rulePacks].sort((a, b) => a.code.localeCompare(b.code) || b.version.localeCompare(a.version, undefined, { numeric: true }));
    }),

  publishRulePack: (input) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "PACK_PUBLISH");
      if (!/^\d+\.\d+\.\d+$/.test(input.version)) fail("VALIDATION_FAILED", "Use a semantic version such as 1.1.0.");
      if (s.rulePacks.some((p) => p.code === input.code && p.version === input.version && p.status !== "draft"))
        fail("VALIDATION_FAILED", `${input.code}@${input.version} already exists; publish a new version.`);
      if (!input.channels.length) fail("VALIDATION_FAILED", "Choose at least one channel.");
      if (!input.ruleIds.length) fail("VALIDATION_FAILED", "Choose at least one rule.");
      const rules = input.ruleIds.map((id) => s.rules.find((r) => r.id === id));
      if (rules.some((r) => !r || r.status !== "approved")) fail("VALIDATION_FAILED", "Only approved rules can be published.");
      if (input.validUntil && input.validUntil <= input.validFrom) fail("VALIDATION_FAILED", "Valid until must be after valid from.");
      // A draft with the same code and version becomes the published pack.
      const draft = s.rulePacks.find((p) => p.code === input.code && p.version === input.version && p.status === "draft");
      const pack = {
        id: draft?.id ?? nextId(s, "pck"),
        code: input.code,
        version: input.version,
        market: input.market,
        channels: input.channels,
        validFrom: input.validFrom,
        validUntil: input.validUntil ?? null,
        status: "published" as const,
        ruleIds: input.ruleIds,
        manifest: { rules: rules.map((r) => ({ ruleId: r!.id, code: r!.code, textHash: sha256Text(r!.standardText) })), qaCaseRefs: input.qaCaseRefs },
        publishedBy: u.id,
        publishedAt: nowIso(),
        revokedReason: null,
      };
      if (draft) Object.assign(draft, pack);
      else s.rulePacks.push(pack);
      record(s, u, "PACK_PUBLISHED", { packRef: `${pack.code}@${pack.version}`, detail: { rules: pack.ruleIds.length, channels: pack.channels } });
      return pack;
    }),

  revokeRulePack: (packId, reason) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "PACK_REVOKE");
      const p = s.rulePacks.find((x) => x.id === packId);
      if (!p) fail("NOT_FOUND");
      if (p.status !== "published") fail("INVALID_TRANSITION", "Only a published pack can be revoked.");
      // Same rule as the API (revokePack): a reason is required, with no minimum length (bug report item 27).
      if (!reason.trim()) fail("VALIDATION_FAILED", "Write the reason for revoking this pack.");
      p.status = "revoked";
      p.revokedReason = reason.trim();
      record(s, u, "PACK_REVOKED", { packRef: `${p.code}@${p.version}`, reason: p.revokedReason });
      return p;
    }),
};
