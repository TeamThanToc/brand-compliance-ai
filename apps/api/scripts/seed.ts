// Owner: Leader (Ownership.md §5). Loads the demo seed (Data.md §9) from fixtures/data into one database.
//   DATABASE_URL=… DEMO_PASSWORD=… pnpm --filter @bcai/api run seed
// Seeds the users of every role (one person holding Maker and Checker), the three demo campaigns with their
// members and channel packs, the guideline rows, the rules, the rule packs and every module flag on.
// Not seeded: asset versions, scoring, decisions, releases and allowed marks; the demo creates those, and
// guideline and mark files live in R2, which this script does not touch.
// Fictional data only (ADR-022): every email must end in @example.com. Each demo account gets DEMO_PASSWORD,
// which is set by whoever runs the script and is never stored in the repository. Running it twice changes
// nothing: every row is keyed by a UUID derived from its fixture id and inserts skip existing rows.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { createDb, schema } from "@bcai/db";
import { passwordProblem } from "../../../packages/domain/src/auth/one-time-links.js";

const FLAGS = [
  "auth", "admin", "campaigns", "roles", "notifications", "assets", "scoring", "review", "release", "history", "rules",
].map((module) => module + ".enabled");

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../fixtures/data");
const load = <T>(name: string): T[] => JSON.parse(readFileSync(path.join(dataDir, name + ".json"), "utf8")) as T[];

/** A stable UUID for a fixture id such as "usr_mai", so a second run finds the same rows. */
function seedId(fixtureId: string) {
  const hex = createHash("sha256").update("bcai-seed/" + fixtureId).digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
const date = (value: string | null | undefined) => value ?? null;

interface User { id: string; displayName: string; email: string; orgRole: "member" | "org_admin"; createdAt: string }
interface Campaign {
  id: string; name: string; ownerId: string; market: string; reviewDeadline: string | null; endsAt: string;
  status: "active" | "locked" | "archived"; createdBy: string; createdAt: string;
}
interface Membership { campaignId: string; userId: string; roles: ("maker" | "checker" | "admin")[]; grantedBy: string; createdAt: string }
interface CampaignPack { campaignId: string; channel: string; packId: string }
interface Guideline {
  id: string; code: string; title: string; versionLabel: string; kind: "brand" | "regulation"; language: "vi" | "en";
  fileName: string; pageCount: number; sha256: string; ingestionStatus: string; createdBy: string; createdAt: string;
}
interface Rule {
  id: string; guidelineId: string; code: string; title: string; standardText: string; howToCheck: string | null;
  testCase: string | null; page: number; checkType: string; appliesTo: string; channels: string[]; intents: string[];
  severity: string; overridable: boolean; needsManual: boolean; status: string; approvedBy: string | null; approvedAt: string | null;
}
interface RulePack {
  id: string; code: string; version: string; market: string; channels: string[]; validFrom: string; validUntil: string | null;
  status: string; ruleIds: string[]; manifest: { rules?: { ruleId: string }[] } & Record<string, unknown>;
  publishedBy: string | null; publishedAt: string | null; revokedReason: string | null;
}

const url = process.env.DATABASE_URL;
const password = process.env.DEMO_PASSWORD;
if (!url || !password) {
  console.error("seed: set DATABASE_URL and DEMO_PASSWORD");
  process.exit(2);
}

const users = load<User>("users");
const notFictional = users.filter((user) => !user.email.endsWith("@example.com"));
if (notFictional.length) {
  console.error("seed: every demo email must end in @example.com (ADR-022)");
  process.exit(2);
}
const weak = users.find((user) => passwordProblem(password, user.email));
if (weak) {
  console.error("seed: DEMO_PASSWORD does not meet the password policy (12 to 128 characters, not a common password)");
  process.exit(2);
}

const { db, close } = createDb(url);
try {
  const passwordHash = await hashPassword(password);
  const id = (fixtureId: string) => seedId(fixtureId);
  const optionalId = (fixtureId: string | null) => (fixtureId ? id(fixtureId) : null);

  await db.transaction(async (tx) => {
    await tx.insert(schema.user).values(users.map((user) => ({
      id: id(user.id), name: user.displayName, displayName: user.displayName, email: user.email,
      emailVerified: true, orgRole: user.orgRole, createdAt: user.createdAt,
    }))).onConflictDoNothing();
    await tx.insert(schema.account).values(users.map((user) => ({
      id: id(user.id + "/credential"), userId: id(user.id), accountId: id(user.id), providerId: "credential", password: passwordHash,
    }))).onConflictDoNothing();

    const guidelines = load<Guideline>("guidelines");
    await tx.insert(schema.guideline).values(guidelines.map((g) => ({
      id: id(g.id), code: g.code, title: g.title, versionLabel: g.versionLabel, kind: g.kind, language: g.language,
      r2Key: `seed/guidelines/${g.code}-${g.versionLabel}.pdf`, sha256: g.sha256, originalName: g.fileName,
      pageTextsR2Key: `seed/guidelines/${g.code}-${g.versionLabel}.pages.json`, pageCount: g.pageCount,
      ingestionStatus: g.ingestionStatus as typeof schema.guideline.$inferInsert.ingestionStatus,
      createdBy: id(g.createdBy), createdAt: g.createdAt,
    }))).onConflictDoNothing();

    const rules = load<Rule>("rules");
    await tx.insert(schema.rule).values(rules.map((r) => ({
      id: id(r.id), guidelineId: id(r.guidelineId), code: r.code, title: r.title, standardText: r.standardText,
      howToCheck: r.howToCheck, testCase: r.testCase, page: r.page,
      checkType: r.checkType as typeof schema.rule.$inferInsert.checkType,
      appliesTo: r.appliesTo as typeof schema.rule.$inferInsert.appliesTo,
      channels: r.channels, intents: r.intents, severity: r.severity as typeof schema.rule.$inferInsert.severity,
      overridable: r.overridable, needsManual: r.needsManual, status: r.status as typeof schema.rule.$inferInsert.status,
      approvedBy: optionalId(r.approvedBy), approvedAt: date(r.approvedAt),
    }))).onConflictDoNothing();

    const packs = load<RulePack>("rule-packs");
    await tx.insert(schema.rulePack).values(packs.map((p) => ({
      id: id(p.id), code: p.code, version: p.version, market: p.market, channels: p.channels,
      validFrom: p.validFrom, validUntil: date(p.validUntil),
      status: p.status as typeof schema.rulePack.$inferInsert.status,
      manifest: { ...p.manifest, rules: (p.manifest.rules ?? []).map((entry) => ({ ...entry, ruleId: id(entry.ruleId) })) },
      publishedBy: optionalId(p.publishedBy), publishedAt: date(p.publishedAt), revokedReason: p.revokedReason,
    }))).onConflictDoNothing();
    await tx.insert(schema.packRule).values(packs.flatMap((p) => p.ruleIds.map((ruleId) => ({ packId: id(p.id), ruleId: id(ruleId) }))))
      .onConflictDoNothing();

    const campaigns = load<Campaign>("campaigns");
    await tx.insert(schema.campaign).values(campaigns.map((c) => ({
      id: id(c.id), name: c.name, ownerId: id(c.ownerId), market: c.market, reviewDeadline: date(c.reviewDeadline),
      endsAt: c.endsAt, status: c.status, createdBy: id(c.createdBy), createdAt: c.createdAt,
    }))).onConflictDoNothing();
    await tx.insert(schema.campaignMember).values(load<Membership>("memberships").flatMap((m) => m.roles.map((role) => ({
      campaignId: id(m.campaignId), userId: id(m.userId), role, grantedBy: id(m.grantedBy), createdAt: m.createdAt,
    })))).onConflictDoNothing();
    await tx.insert(schema.campaignPack).values(load<CampaignPack>("campaign-packs").map((cp) => ({
      campaignId: id(cp.campaignId), channel: cp.channel as typeof schema.campaignPack.$inferInsert.channel, packId: id(cp.packId),
    }))).onConflictDoNothing();

    await tx.insert(schema.featureFlag).values(FLAGS.map((key) => ({ key, enabled: true })))
      .onConflictDoUpdate({ target: schema.featureFlag.key, set: { enabled: true, updatedAt: new Date().toISOString() } });
  });
  console.log(`seed: ${users.length} users (password from DEMO_PASSWORD), campaigns, rules, packs and ${FLAGS.length} flags on`);
} finally {
  await close();
}
