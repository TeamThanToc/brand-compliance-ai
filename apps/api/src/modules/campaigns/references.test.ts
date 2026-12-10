import { expect, it, vi } from "vitest";
import { createCampaignReferenceService } from "./references.js";
import type { SqlExecutor, TransactionalStore } from "../roles/authorization.js";

// Service-level test: a small fake answers each statement by its SQL. The real-Postgres run comes with the PGlite suite.
const adminId = "019abcde-0000-7000-8000-000000000001";
const campaignId = "019abcde-0000-7000-8000-000000000003";
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
const input = {
  label: "Nera logo", ownerName: "Nera Example", sha256: "a".repeat(64), channels: ["web" as const],
  validFrom: "2026-12-01T00:00:00.000Z", validUntil: "2027-03-31T00:00:00.000Z", permissionRef: "PERM-001",
};

function setup() {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("FROM campaign WHERE id = $1 FOR UPDATE")) return { rows: [{ market: "SG", status: "active" }] };
    if (sql.includes('u.org_role AS "orgRole"')) return { rows: [{ orgRole: "member", roles: ["admin"], campaignExists: true }] };
    if (sql.includes("SELECT 1 FROM allowed_mark")) return { rows: [] };
    throw new Error(`Unexpected statement: ${sql}`);
  });
  const executor = { query } as unknown as SqlExecutor;
  const db: TransactionalStore = { ...executor, transaction: (run) => run(executor) };
  const storage = { put: vi.fn(), delete: vi.fn() };
  const recordEvent = vi.fn();
  const service = createCampaignReferenceService(db, {
    storage, newId: () => "019abcde-0000-7000-8000-000000000009", recordEvent, recordDenied: vi.fn(),
  });
  return { service, storage, recordEvent };
}

const session = { userId: adminId, requestId: "request-test" };

it("AC-CAMP-04.2 refuses a mark without a permission reference", async () => {
  const { service, storage, recordEvent } = setup();
  await expect(service.createMark(session, campaignId, { ...input, permissionRef: "   " }, { name: "logo.png", bytes: png }))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  expect(storage.put).not.toHaveBeenCalled();
  expect(recordEvent).not.toHaveBeenCalled();
});

it("AC-CAMP-04.2 refuses an SVG mark image", async () => {
  const { service, storage, recordEvent } = setup();
  await expect(service.createMark(session, campaignId, input, { name: "logo.svg", bytes: svg }))
    .rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  expect(storage.put).not.toHaveBeenCalled();
  expect(recordEvent).not.toHaveBeenCalled();
});
