// Owner: M4 (Ownership.md). Release routes, behind `release.enabled`: the list with the gate preview
// (FR-REL-01, SCR-15), releasing a version (FR-REL-02 … 06) and the release detail (FR-REL-04, 05; SCR-16).
// Readers outside the campaign get NOT_FOUND, so a campaign's existence is not revealed.
import { Hono, type Context } from "hono";
import { releaseRoutes, type ReleaseCandidateItem } from "@bcai/contracts";
import type { AppEnv, Bindings } from "../../env.js";
import { bindRoute } from "../../bind.js";
import { fail } from "../../errors.js";
import { auditContext } from "../history/record.js";
import { enqueueNotificationEmails } from "../notifications/worker.js";
import { signReleaseExportLink, verifyReleaseExportLink, type ExportFileKind } from "./export-links.js";
import { exportLinksOf, pendingExportLinks, releaseVersion, toReleaseRecord, type ExportLinks } from "./release.js";
import { openReleaseStore, type CandidateRow, type ReleaseStore } from "./store.js";
// apps/api does not depend on @bcai/domain yet (see modules/history/record.ts).
import { evaluateReleaseGates, exportFiles } from "../../../../../packages/domain/src/release/index.js";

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

async function exportSigningKey(env: Bindings | undefined) {
  const secret = env && "BETTER_AUTH_SECRET" in env ? env.BETTER_AUTH_SECRET : undefined;
  if (typeof secret !== "string" || !secret) return null;
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function exportKindOf(key: string): ExportFileKind {
  if (key.endsWith("-manifest.json")) return "manifest";
  if (key.endsWith("-summary.html")) return "summary";
  return "asset";
}

async function exportLinksFor(c: Context<AppEnv>, now: Date): Promise<ExportLinks> {
  const key = await exportSigningKey(c.env);
  if (!key) return pendingExportLinks;
  return {
    url: async (file, releaseId, userId) =>
      `/api/releases/exports/${await signReleaseExportLink(key, { releaseId, kind: exportKindOf(file.key), userId }, now)}`,
  };
}

const app = new Hono<AppEnv>();
const downloadExport = routeOf("downloadReleaseExport");

app.use(downloadExport.path, async (c, next) => {
  const logger = c.get("log");
  c.set("log", {
    info: (event, fields) => logger.info(event, event === "request" ? { ...fields, path: downloadExport.path } : fields),
    error: logger.error,
  });
  await next();
});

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

bindRoute(
  app,
  routeOf("listReleases"),
  (c, { session }) =>
    withStore(c.env, async (store) => {
      c.header("Cache-Control", "private, no-store");
      return c.json(await store.releases(session!));
    }),
  FLAG,
);

bindRoute(
  app,
  routeOf("releaseVersion"),
  (c, { params, session }) =>
    withStore(c.env, async (store) => {
      const campaignId = await store.campaignOfVersion(params.versionId);
      if (!campaignId) return fail("NOT_FOUND");
      const roles = await store.campaignRoles(campaignId, session!.userId);
      if (roles.length === 0 && session!.orgRole !== "org_admin") return fail("NOT_FOUND");
      const ctx = auditContext(c, roles);
      if (!roles.includes("admin")) {
        // A refused attempt at a guarded action is recorded (FR-HIST-01).
        await store.recordRefusal(ctx, {
          action: "RELEASE",
          outcome: "denied",
          reason: "FORBIDDEN: Requires campaign role admin.",
          campaignId,
          versionId: params.versionId,
          detail: { errorCode: "FORBIDDEN" },
        });
        return fail("FORBIDDEN");
      }
      const now = c.get("deps").now();
      const links = await exportLinksFor(c, now);
      const emailIds: string[] = [];
      const record = await releaseVersion({
        store,
        links,
        ctx,
        userId: session!.userId,
        versionId: params.versionId,
        now,
        appOrigin: new URL(c.req.url).origin,
        onEmailIds: (ids) => emailIds.push(...ids),
      });
      await enqueueNotificationEmails(c.env, emailIds);
      return c.json(record, 201);
    }),
  FLAG,
);

bindRoute(
  app,
  routeOf("getReleaseDetail"),
  (c, { params, session }) =>
    withStore(c.env, async (store) => {
      const found = await store.releaseById(params.releaseId);
      if (!found) return fail("NOT_FOUND");
      const roles = await store.campaignRoles(found.campaignId, session!.userId);
      if (roles.length === 0 && session!.orgRole !== "org_admin") return fail("NOT_FOUND");
      const links = await exportLinksFor(c, c.get("deps").now());
      const files = await exportLinksOf(links, found.release, found.originalName, found.mime, session!.userId);
      c.header("Cache-Control", "private, no-store");
      return c.json(toReleaseRecord(found.release, files));
    }),
  FLAG,
);

bindRoute(
  app,
  downloadExport,
  async (c, { params, session }) => {
    const key = await exportSigningKey(c.env);
    if (!key) return fail("INTERNAL");
    const link = await verifyReleaseExportLink(key, params.token, session!.userId, c.get("deps").now());
    if (!link) return fail("NOT_FOUND");
    return withStore(c.env, async (store) => {
      const found = await store.releaseById(link.releaseId);
      if (!found) return fail("NOT_FOUND");
      const roles = await store.campaignRoles(found.campaignId, session!.userId);
      const isOwner = found.campaignOwnerId === session!.userId;
      if (roles.length === 0 && session!.orgRole !== "org_admin" && !isOwner) return fail("NOT_FOUND");
      if (!roles.includes("admin") && !isOwner) {
        await store.recordRefusal(auditContext(c, roles), {
          action: "RELEASE_EXPORTED",
          outcome: "denied",
          reason: "FORBIDDEN: Only a campaign Admin or the campaign owner can download release exports.",
          campaignId: found.campaignId,
          assetId: found.assetId ?? null,
          versionId: found.release.versionId,
          releaseId: found.release.id,
          detail: { errorCode: "FORBIDDEN", kind: link.kind },
        });
        return fail("FORBIDDEN");
      }
      const files = exportFiles(found.release.id, found.release.displayId, found.originalName, found.mime);
      const target = files[link.kind];
      const object = await store.readExportObject?.(target.key);
      if (!object) return fail("NOT_FOUND");
      try {
        await store.recordExport?.(auditContext(c, roles), {
          action: "RELEASE_EXPORTED",
          campaignId: found.campaignId,
          assetId: found.assetId ?? null,
          versionId: found.release.versionId,
          fileSha256: link.kind === "asset" ? found.release.sha256 : null,
          releaseId: found.release.id,
          detail: { fileName: target.fileName, kind: link.kind },
        });
        const filename = encodeURIComponent(target.fileName).replace(/['()*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
        return new Response(object.body, {
          headers: {
            "Content-Type": target.contentType,
            ...(typeof object.size === "number" ? { "Content-Length": String(object.size) } : {}),
            "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
            "Cache-Control": "private, no-store",
            "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'self'",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
          },
        });
      } catch (error) {
        if (!object.body.locked) void object.body.cancel().catch(() => undefined);
        throw error;
      }
    });
  },
  FLAG,
);

export default app;
