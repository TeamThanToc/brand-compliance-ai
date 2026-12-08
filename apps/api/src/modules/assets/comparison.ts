import { schema, type Db } from "@bcai/db";
import { and, eq, lt } from "drizzle-orm";
import { compareVersions, comparisonPredecessor } from "../../../../../packages/domain/src/assets/compare.js";
import type { Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { versionDetail } from "./data.js";

export async function readVersionComparison(db: Db, actor: Session, versionId: string) {
  const current = await versionDetail(db, actor, versionId);
  const earlier = await db.select({
    id: schema.assetVersion.id,
    versionNo: schema.assetVersion.versionNo,
    status: schema.assetVersion.status,
  }).from(schema.assetVersion).where(and(
    eq(schema.assetVersion.assetId, current.asset.id),
    lt(schema.assetVersion.versionNo, current.version.versionNo),
  ));
  const predecessor = comparisonPredecessor(earlier, current.version.versionNo);
  if (!predecessor) throw new ApiFailure("NOT_FOUND", "This version has no predecessor.");
  const previous = await versionDetail(db, actor, predecessor.id);
  return compareVersions(previous, current);
}
