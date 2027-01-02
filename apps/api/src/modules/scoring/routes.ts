// Owner: M2 (Ownership.md); first written by the Leader at integration. Scoring progress and Retry by a person
// (FR-SCORE-10, FR-SCORE-13). Access follows M1's version read: a campaign member or the org admin sees it.
import { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { schema } from "@bcai/db";
import { scoringRoutes, type CheckRun } from "@bcai/contracts";
import { retryScoring, safeRunErrorMessage, type ScoringQueue } from "@bcai/llm";
// Reached by path: @bcai/domain does not re-export ./scoring yet (same as packages/llm/src/scoring/domain.ts).
import { POLL_STEPS_SECONDS } from "../../../../../packages/domain/src/scoring/progress.js";
import { MAX_RUN_ATTEMPTS } from "../../../../../packages/domain/src/scoring/recovery.js";
import type { AppEnv, Session } from "../../env.js";
import { bindRoute } from "../../bind.js";
import { ApiFailure } from "../../errors.js";
import { publicVersion, readVersion } from "../assets/data.js";
import { withAssetDb } from "../assets/routes.js";
import { recordRefusal } from "../history/record.js";
import { createPgScoringStore, type ScoringBucket } from "./store.js";

const progress = scoringRoutes.find((route) => route.operationId === "getScoringProgress")!;
const retry = scoringRoutes.find((route) => route.operationId === "retryScoring")!;
const app = new Hono<AppEnv>();
const flag = { flag: "scoring.enabled" };
const CHECK_ORDER = { logo: 0, brand: 1, mas: 2 } as const;

function user(session: Session | null): Session {
  if (!session) throw new ApiFailure("FORBIDDEN");
  return session;
}
const iso = (v: string | null) => (v === null ? null : new Date(v).toISOString());

/** Next refresh: 2, 4, 8, then 15 seconds, counted from when the version entered `scoring`. */
function nextPoll(status: string, since: string): number | null {
  if (status !== "scoring") return null;
  const elapsed = (Date.now() - Date.parse(since)) / 1000;
  let total = 0;
  for (const step of POLL_STEPS_SECONDS) {
    total += step;
    if (elapsed < total) return step;
  }
  return POLL_STEPS_SECONDS[POLL_STEPS_SECONDS.length - 1]!;
}

bindRoute(app, progress, (c, { params, session }) => withAssetDb(c.env, async (db) => {
  const { version } = await readVersion(db, user(session), params.versionId);
  const rows = await db.selectDistinctOn([schema.checkRun.checkType]).from(schema.checkRun)
    .where(eq(schema.checkRun.versionId, version.id))
    .orderBy(schema.checkRun.checkType, desc(schema.checkRun.round));
  const runs: CheckRun[] = rows
    .sort((a, b) => CHECK_ORDER[a.checkType] - CHECK_ORDER[b.checkType])
    .map((r) => ({
      id: r.id, displayId: r.displayId, versionId: r.versionId, checkType: r.checkType, round: r.round, status: r.status,
      naReason: r.naReason, packId: r.packId ?? "", attempts: Math.min(r.attempts, MAX_RUN_ATTEMPTS), errorCode: r.errorCode,
      errorMessage: r.errorCode ? safeRunErrorMessage(r.errorCode) : r.errorMessage,
      createdAt: new Date(r.createdAt).toISOString(), settledAt: iso(r.settledAt),
    }));
  return c.json({ versionId: version.id, versionStatus: version.status, runs, recommendedNextPollSeconds: nextPoll(version.status, version.statusChangedAt) });
}), flag);

bindRoute(app, retry, async (c, { params, session }) => {
  const actor = user(session);
  const now = c.get("deps").now();
  const queue = c.env.WORK as ScoringQueue | undefined;
  if (!queue) throw new ApiFailure("INTERNAL");
  return withAssetDb(c.env, async (db) => {
    const { version, asset, campaign, roles } = await readVersion(db, actor, params.versionId);
    // The preparer (a Maker) or a campaign Admin may retry (FR-ROLE-03).
    const allowed = roles.includes("admin") || (roles.includes("maker") && version.preparedBy === actor.userId);
    const actorRoles = [...roles, ...(actor.orgRole === "org_admin" ? ["org_admin" as const] : [])];
    if (!allowed) {
      await recordRefusal(db, { actor: { userId: actor.userId, roles: actorRoles }, requestId: c.get("requestId") }, {
        action: "SCORING_RETRIED",
        outcome: "denied",
        reason: "FORBIDDEN: Only the preparer or a campaign Admin can retry.",
        campaignId: campaign.id,
        assetId: asset.id,
        versionId: version.id,
        fileSha256: version.sha256,
        detail: { errorCode: "FORBIDDEN" },
      });
      throw new ApiFailure("FORBIDDEN");
    }
    if (campaign.status !== "active" || Date.parse(campaign.endsAt) <= now.getTime()) throw new ApiFailure("CAMPAIGN_INACTIVE");
    const store = createPgScoringStore({
      db,
      bucket: c.env.BUCKET as unknown as ScoringBucket,
      actor: { userId: actor.userId, roles: actorRoles },
      requestId: c.get("requestId"),
    });
    const outcome = await retryScoring({ versionId: version.id, allowed }, { store, queue, now: () => now });
    if (!outcome.ok) throw new ApiFailure(outcome.code);
    const [updated] = await db.select().from(schema.assetVersion).where(eq(schema.assetVersion.id, version.id));
    return c.json(publicVersion(updated!, asset));
  });
}, flag);

export default app;
