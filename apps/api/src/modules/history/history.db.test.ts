// Owner: M4 (Ownership.md). Database test of migration 0004_history_append_only (FR-HIST-01, Data.md §4).
// It needs a Postgres with the migrations applied: the gatekeeper's `ci` branch through CI_DATABASE_URL
// (QA-Testing.md §2, "Database" layer). Without it, it does not run. Everything runs in a transaction
// that is rolled back.
import { sql } from "drizzle-orm";
import { createDb, uuidv7, type Db } from "@bcai/db";
import { afterAll, describe, expect, it } from "vitest";

// apps/api is typed for Workers (no Node types); the tests themselves run in Node under Vitest.
const url = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI_DATABASE_URL;

class Rollback extends Error {}

function unwrapError(err: unknown): string {
  const parts: string[] = [];
  for (let cur = err; cur && typeof cur === "object"; cur = (cur as { cause?: unknown }).cause) {
    if ("message" in cur && typeof (cur as { message: unknown }).message === "string") {
      parts.push((cur as { message: string }).message);
    }
  }
  return parts.join(" | ") || String(err);
}

describe.skipIf(!url)("FR-HIST-01 audit_event is append-only (migration 0004_history_append_only)", () => {
  const { db, close } = url ? createDb(url) : ({} as ReturnType<typeof createDb>);
  afterAll(async () => close?.());

  it("AC-HIST-01.2 refuses UPDATE and DELETE on audit_event under the app role", async () => {
    try {
      await db.transaction(async (tx) => {
        const eventId = uuidv7();
        await tx.execute(sql`insert into audit_event(event_id, action, outcome, request_id) values (${eventId}, 'SIGNED_IN', 'ok', 'req-ac-hist-01-2')`);

        // The Worker's role (Data.md §4: app_rw). Switch into it when allowed by current_user;
        // otherwise run under the connecting role (the trigger refuses every role alike).
        await tx.transaction((sp) => sp.execute(sql`set local role app_rw`)).catch(() => undefined);

        await expect(
          tx.transaction((sp) => sp.execute(sql`update audit_event set reason = 'tampered' where event_id = ${eventId}`)).catch((err) => {
            throw new Error(unwrapError(err));
          }),
        ).rejects.toThrow(/append-only; UPDATE is refused|permission denied/);
        await expect(
          tx.transaction((sp) => sp.execute(sql`delete from audit_event where event_id = ${eventId}`)).catch((err) => {
            throw new Error(unwrapError(err));
          }),
        ).rejects.toThrow(/append-only; DELETE is refused|permission denied/);

        const still = await tx.execute(sql`select reason from audit_event where event_id = ${eventId}`);
        expect(still.rows).toEqual([{ reason: null }]);
        throw new Rollback();
      });
      throw new Error("expected Rollback");
    } catch (err) {
      if (!(err instanceof Rollback)) throw err;
    }
  });

  it("AC-HIST-01.2 still accepts INSERT", async () => {
    await expect(
      (db as Db).transaction(async (tx) => {
        await tx.execute(sql`insert into audit_event(event_id, action, outcome, request_id) values (${uuidv7()}, 'SIGNED_OUT', 'ok', 'req-ac-hist-01-2b')`);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  });
});
