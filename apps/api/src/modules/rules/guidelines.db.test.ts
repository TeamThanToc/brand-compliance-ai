// Owner: M6 (Ownership.md). Database test of the guideline upload's history row (FR-RULE-01, FR-HIST-01).
// It needs a Postgres with the migrations applied: the gatekeeper's `ci` branch through CI_DATABASE_URL
// (QA-Testing.md §2, "Database" layer). Without it it does not run. The test runs in a transaction that is
// rolled back, and the file store is an in-memory fake.
import { createDb, schema, uuidv7, type Db } from "@bcai/db";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { storeGuideline, type GuidelineBucket } from "./guidelines.js";

const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;

class Rollback extends Error {}

function memoryBucket(): GuidelineBucket {
  const store = new Map<string, Blob | string>();
  return {
    async put(key, value) { store.set(key, value); return { size: typeof value === "string" ? value.length : value.size }; },
    async get() { return null; },
    async delete(key) { store.delete(key); },
  };
}

function uploadRequest(code: string) {
  const form = new FormData();
  form.set("file", new File(["%PDF-1.7 sample"], "nera-sample.pdf", { type: "application/pdf" }));
  form.set("meta", JSON.stringify({
    code, title: "Nera sample guideline", versionLabel: "v0.1", kind: "brand", language: "en",
    pageCount: 1, sha256: "a".repeat(64), pageTexts: ["Sample page"],
  }));
  return new Request("https://app.example.com/api/admin/guidelines", { method: "POST", body: form });
}

describe.skipIf(!url)("FR-RULE-01 guideline upload on Postgres", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  it("AC-HIST-01.1 records GUIDELINE_UPLOADED with the upload, in the same transaction", async () => {
    await db.transaction(async (tx) => {
      const admin = uuidv7();
      const tag = admin.slice(-12);
      await tx.execute(sql`insert into "user"(id, name, email, display_name, org_role) values (${admin}, 'Olivia', ${`olivia-${tag}@example.com`}, 'Olivia', 'org_admin')`);
      const { guideline } = await storeGuideline(tx as unknown as Db, memoryBucket(), { userId: admin, orgRole: "org_admin" }, uploadRequest(`NF-T${tag}`.toUpperCase()), "req-test-0003");
      const rows = await tx.select().from(schema.auditEvent)
        .where(and(eq(schema.auditEvent.actorId, admin), eq(schema.auditEvent.action, "GUIDELINE_UPLOADED")));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ outcome: "ok", requestId: "req-test-0003", actorRoles: ["org_admin"] });
      expect(rows[0]?.detail).toMatchObject({ guidelineId: guideline.id, code: guideline.code, versionLabel: "v0.1" });
      throw new Rollback();
    }).catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  });
});
