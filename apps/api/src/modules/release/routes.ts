// Owner: M4 (Ownership.md). Release list with the gate preview (FR-REL-01, SCR-15), behind `release.enabled`.
// POST /api/versions/:versionId/release and GET /api/releases/:releaseId answer with the manifest and
// the export (FR-REL-04, FR-REL-05), so they come with issue #21.
import { Hono } from "hono";
import { releaseRoutes, type ReleaseCandidateItem } from "@bcai/contracts";
import type { AppEnv } from "../../env.js";
import { bindRoute } from "../../bind.js";
import { openReleaseStore, type CandidateRow, type ReleaseStore } from "./store.js";
// apps/api does not depend on @bcai/domain yet (see modules/history/record.ts).
import { evaluateReleaseGates } from "../../../../../packages/domain/src/release/index.js";

const FLAG = { flag: "release.enabled" };
/** The contract route with this operationId: bound by id, never by its position in the route list. */
function routeOf<Id extends (typeof releaseRoutes)[number]["operationId"]>(id: Id) {
  const route = releaseRoutes.find((r): r is Extract<(typeof releaseRoutes)[number], { operationId: Id }> => r.operationId === id);
  if (!route) throw new Error(`No contract route ${id}`);
  return route;
}

/** One row of the release list, its gates evaluated now for this reader. */
export function toCandidate(r: CandidateRow, storedSha256: string | null, userId: string, now: Date): ReleaseCandidateItem {
  const gates = evaluateReleaseGates(
    {
      version: { status: r.status, versionNo: r.versionNo, sha256: r.sha256, preparedBy: r.preparedBy },
      latestVersionNo: r.latestVersionNo,
      storedSha256,
      campaign: { status: r.campaignStatus, endsAt: r.campaignEndsAt },
      packs: r.packs,
      marks: r.marks,
      approverId: r.approval?.actorId ?? null,
      // The list only holds campaigns where the reader is Admin.
      releaser: { userId, isCampaignAdmin: true },
    },
    now,
  );
  const failing = gates.filter((g) => !g.passed);
  return {
    versionId: r.versionId,
    displayRef: `${r.assetDisplayId} v${r.versionNo}`,
    assetName: r.assetName,
    campaignId: r.campaignId,
    campaignName: r.campaignName,
    // An approved version was submitted, and submission requires a channel (FR-ASSET-02); same default as the prototype.
    channel: r.channel ?? "print",
    isSuperseded: r.versionNo !== r.latestVersionNo,
    approvalDisplayId: r.approval?.displayId ?? "—",
    approvingCheckerName: r.approval?.actorName ?? "—",
    approvedAt: r.approval?.at ?? r.statusChangedAt,
    gates,
    canRelease: failing.length === 0,
    blockedReason: failing[0]?.failureMessage ?? null,
  };
}

/** Releasable first, superseded last (ADR-043); newest approval first within each group. */
export const byReleaseOrder = (a: ReleaseCandidateItem, b: ReleaseCandidateItem) =>
  Number(a.isSuperseded) - Number(b.isSuperseded) || b.approvedAt.localeCompare(a.approvedAt);

async function withStore<T>(env: AppEnv["Bindings"] | undefined, run: (store: ReleaseStore) => Promise<T>): Promise<T> {
  const store = openReleaseStore(env);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

const app = new Hono<AppEnv>();

bindRoute(
  app,
  routeOf("listReleaseCandidates"),
  (c, { session }) =>
    withStore(c.env, async (store) => {
      const now = c.get("deps").now();
      const rows = await store.candidates(session!.userId);
      const hashes = await Promise.all(rows.map((r) => store.storedSha256(r.r2Key)));
      return c.json(rows.map((r, i) => toCandidate(r, hashes[i]!, session!.userId, now)).sort(byReleaseOrder));
    }),
  FLAG,
);

export default app;
