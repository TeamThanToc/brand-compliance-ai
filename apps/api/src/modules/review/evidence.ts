// Owner: M3 (Ownership.md). The evidence file of an override, for any member of its campaign, so the
// Admin can check it before release (FR-REVIEW-04, ADR-067).
import { schema, type Db } from "@bcai/db";
import { eq } from "drizzle-orm";
import type { Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { readVersion } from "../assets/data.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readDecisionEvidence(db: Db, actor: Session, decisionId: string) {
  if (!UUID.test(decisionId)) throw new ApiFailure("NOT_FOUND");
  const [row] = await db.select({
    versionId: schema.decision.versionId, key: schema.decision.evidenceR2Key, name: schema.decision.evidenceFileName,
  }).from(schema.decision).where(eq(schema.decision.id, decisionId));
  if (!row) throw new ApiFailure("NOT_FOUND");
  await readVersion(db, actor, row.versionId);
  if (!row.key) throw new ApiFailure("NOT_FOUND");
  return { key: row.key, name: row.name ?? "evidence" };
}
