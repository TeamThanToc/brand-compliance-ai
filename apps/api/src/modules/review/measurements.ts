// Owner: M3 (Ownership.md). The rules of a version's packs that the Checker must measure (ADR-040). Read by
// the approval (server-side refusal) and by the version detail (what the screen asks to confirm).
import { schema, type Db } from "@bcai/db";
import type { Channel, Intent } from "@bcai/contracts";
import { eq } from "drizzle-orm";
import { measurementRules } from "../../../../../packages/domain/src/review/decisions.js";

const { checkRun, packRule, rule } = schema;

export async function versionMeasurements(db: Pick<Db, "select">, versionId: string, channel: Channel | null, intent: Intent | null) {
  if (channel !== "social" && channel !== "web") return [];
  const rows = await db.select({
    id: rule.id, code: rule.code, checkType: rule.checkType, status: rule.status, appliesTo: rule.appliesTo, channels: rule.channels,
    intents: rule.intents, severity: rule.severity, needsManual: rule.needsManual, standardText: rule.standardText,
  }).from(checkRun)
    .innerJoin(packRule, eq(packRule.packId, checkRun.packId))
    .innerJoin(rule, eq(rule.id, packRule.ruleId))
    .where(eq(checkRun.versionId, versionId));
  const rules = rows.map((r) => ({ ...r, channels: r.channels as Channel[], intents: r.intents as Intent[] }));
  const found = new Map(measurementRules(rules, channel, intent).map((r) => [r.code, { code: r.code, text: r.standardText }]));
  return [...found.values()].sort((a, b) => a.code.localeCompare(b.code));
}
