import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { AllowedMarkInputSchema, UPLOAD_LIMITS } from "@bcai/contracts";
import { uuidv7 } from "@bcai/db";
import { ApiFailure } from "../../errors.js";
import type { AppEnv, ModuleApp } from "../../env.js";
import { bindModuleRoute } from "../roles/bind.js";
import { historyFor } from "../roles/history.js";
import { campaignRoute } from "./contract-route.js";
import { createCampaignReferenceService, type MarkStorage } from "./references.js";

interface MarkBucket {
  put(key: string, bytes: Uint8Array, options: { sha256: string; httpMetadata: { contentType: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}
function storage(c: Context<AppEnv>): MarkStorage {
  function bucket() {
    const b = c.env.BUCKET as Partial<MarkBucket> | undefined;
    if (!b?.put || !b.delete) throw new Error("R2 mark storage is not configured");
    return b as MarkBucket;
  }
  return {
    async put(key, bytes, mime, sha256) {
      const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
      const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
      if (hash !== sha256) throw new ApiFailure("HASH_MISMATCH");
      await bucket().put(key, bytes, { sha256, httpMetadata: { contentType: mime } });
    },
    delete: (key) => bucket().delete(key),
  };
}
function service(db: Parameters<typeof createCampaignReferenceService>[0], c: Context<AppEnv>) {
  return createCampaignReferenceService(db, { newId: uuidv7, ...historyFor(c.get("deps"), c.env), storage: storage(c) });
}
export function addReferenceRoutes(app: ModuleApp) {
  const packs = campaignRoute("listCampaignPacks");
  const setPack = campaignRoute("setCampaignPack");
  const marks = campaignRoute("listAllowedMarks");
  const create = campaignRoute("createAllowedMark");
  const end = campaignRoute("endAllowedMark");
  const flag = "campaigns.enabled";
  bindModuleRoute(app, packs, flag, (db, actor, { params }, c) => service(db, c).listPacks(actor, params.campaignId));
  bindModuleRoute(app, setPack, flag, (db, actor, { params, body }, c) =>
    service(db, c).setPack(actor, params.campaignId, params.channel, body.packId));
  bindModuleRoute(app, marks, flag, (db, actor, { params }, c) => service(db, c).listMarks(actor, params.campaignId));
  app.post(create.path, bodyLimit({ maxSize: UPLOAD_LIMITS.markBytes + 64 * 1024,
    onError: () => { throw new ApiFailure("FILE_TOO_LARGE"); } }));
  bindModuleRoute(app, create, flag, async (db, actor, { params }, c) => {
    let form: FormData;
    let meta: unknown;
    try {
      form = await c.req.formData();
      meta = JSON.parse(String(form.get("meta")));
    } catch { throw new ApiFailure("VALIDATION_FAILED"); }
    const parsed = AllowedMarkInputSchema.safeParse(meta);
    const file = form.get("file");
    if (!parsed.success || !file || typeof file === "string") throw new ApiFailure("VALIDATION_FAILED");
    if (file.size > UPLOAD_LIMITS.markBytes) throw new ApiFailure("FILE_TOO_LARGE");
    return service(db, c).createMark(actor, params.campaignId, parsed.data, {
      name: file.name, bytes: new Uint8Array(await file.arrayBuffer()),
    });
  });
  bindModuleRoute(app, end, flag, (db, actor, { params, body }, c) =>
    service(db, c).endMark(actor, params.campaignId, params.markId, body.validUntil));
}
