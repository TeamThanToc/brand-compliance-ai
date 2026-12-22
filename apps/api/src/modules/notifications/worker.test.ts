// Owner: M5 (Ownership.md). Tests for transactional in-app notifications and Resend email queue (FR-NOTIF-01, FR-NOTIF-02).
import { describe, expect, it, vi } from "vitest";
import { schema } from "@bcai/db";

interface StoredNotif {
  id: string;
  userId: string;
  kind: string;
  emailStatus: string;
  payload: Record<string, unknown>;
}

const state = {
  rows: new Map<string, StoredNotif>(),
  userEmail: "mai@example.com",
  reserveOk: true,
};

vi.mock("@bcai/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@bcai/db")>();
  return {
    ...actual,
    createDb: () => ({
      db: {
        select() {
          return {
            from() {
              const chain = {
                innerJoin: () => chain,
                where: async () => {
                  const first = [...state.rows.values()].find((r) => r.emailStatus === "pending");
                  return first
                    ? [{ id: first.id, emailStatus: first.emailStatus, payload: first.payload, email: state.userEmail }]
                    : [];
                },
              };
              return chain;
            },
          };
        },
        update() {
          return {
            set(patch: { emailStatus?: string; payload?: unknown }) {
              return {
                where: async () => {
                  for (const row of state.rows.values()) {
                    if (patch.emailStatus) row.emailStatus = patch.emailStatus;
                    if (patch.payload) row.payload = { ...row.payload, retryState: "queued" };
                  }
                },
              };
            },
          };
        },
      },
      close: async () => undefined,
    }),
  };
});

vi.mock("../auth/access-mail.js", () => ({
  reserveEmailAttempt: async () => state.reserveOk,
}));

const { consumeNotificationMessage, enqueueNotificationEmails, notifyInTx } = await import("./worker.js");

function makeFakeTx() {
  const inserted: StoredNotif[] = [];
  const members = [
    { userId: "user-maker", role: "maker" },
    { userId: "user-checker-1", role: "checker" },
    { userId: "user-checker-2", role: "checker" },
    { userId: "user-admin", role: "admin" },
  ];
  const tx = {
    select() {
      return {
        from(table: unknown) {
          const chain = {
            innerJoin: () => chain,
            where: async () => {
              if (table === schema.notification) {
                return inserted
                  .filter((r) => r.payload.eventId === lastEventId)
                  .map((r) => ({ id: r.id, emailStatus: r.emailStatus }));
              }
              if (table === schema.assetVersion) {
                return [{
                  assetId: "asset-1",
                  campaignId: "camp-1",
                  assetDisplayId: "AST-001",
                  versionNo: 2,
                  preparer: "user-maker",
                  owner: "user-owner",
                }];
              }
              if (table === schema.campaignMember) return members;
              return [];
            },
          };
          return chain;
        },
      };
    },
    insert() {
      return {
        values: async (rows: StoredNotif[]) => {
          inserted.push(...rows);
        },
      };
    },
    update() {
      return { set: () => ({ where: async () => undefined }) };
    },
  };
  let lastEventId = "";
  return {
    tx: tx as unknown as Parameters<typeof notifyInTx>[0],
    inserted,
    setLookupEventId: (id: string) => {
      lastEventId = id;
    },
  };
}

describe("Notification worker (FR-NOTIF-01, FR-NOTIF-02)", () => {
  it("AC-NOTIF-01.1 creates in-app rows excluding the actor, deduplicates by eventId, and sets emailStatus by kind", async () => {
    const fake = makeFakeTx();

    // scoring_failed notifies the preparer and admins in-app only (no email queued).
    fake.setLookupEventId("evt-fail");
    const failIds = await notifyInTx(fake.tx, "https://app.example.com/", {
      eventId: "evt-fail",
      kind: "scoring_failed",
      versionId: "ver-1",
      actorId: null,
      title: "Scoring failed",
      message: "AST-001 v2 could not finish scoring.",
    });
    expect(failIds).toEqual([]);
    expect(fake.inserted.map((r) => r.userId)).toEqual(["user-maker", "user-admin"]);
    expect(fake.inserted.every((r) => r.emailStatus === "none")).toBe(true);

    // version_scored notifies preparer and checkers in-app only.
    fake.setLookupEventId("evt-scored");
    const scoredIds = await notifyInTx(fake.tx, "https://app.example.com", {
      eventId: "evt-scored",
      kind: "version_scored",
      versionId: "ver-1",
      actorId: null,
      title: "Scoring complete",
      message: "AST-001 v2 ready.",
    });
    expect(scoredIds).toEqual([]);
    expect(fake.inserted.filter((r) => r.kind === "version_scored").map((r) => r.userId)).toEqual([
      "user-maker",
      "user-checker-1",
      "user-checker-2",
    ]);

    // version_rejected queues email for the preparer with the target link, and excludes the rejecting actor if same user.
    fake.setLookupEventId("evt-reject");
    const rejectedIds = await notifyInTx(fake.tx, "https://app.example.com/", {
      eventId: "evt-reject",
      kind: "version_rejected",
      versionId: "ver-1",
      actorId: "user-checker-1",
      title: "Version rejected",
      message: "Fix mark spacing.",
      comment: "Fix mark spacing.",
    });
    expect(rejectedIds).toHaveLength(1);
    const rejectedRow = fake.inserted.find((r) => r.kind === "version_rejected");
    expect(rejectedRow?.emailStatus).toBe("pending");
    expect(rejectedRow?.payload.targetUrl).toBe("/campaigns/camp-1/assets/asset-1/versions/ver-1");
    expect((rejectedRow?.payload.email as { text?: string })?.text).toContain("https://app.example.com/campaigns/camp-1/assets/asset-1/versions/ver-1");

    // Replaying the same eventId does not insert duplicates and returns pending email IDs.
    const replayIds = await notifyInTx(fake.tx, "https://app.example.com", {
      eventId: "evt-reject",
      kind: "version_rejected",
      versionId: "ver-1",
      actorId: "user-checker-1",
      title: "Version rejected",
      message: "Fix mark spacing.",
      comment: "Fix mark spacing.",
    });
    expect(replayIds).toEqual(rejectedIds);
    expect(fake.inserted.filter((r) => r.kind === "version_rejected")).toHaveLength(1);

    // version_released notifies owner + preparer excluding the actor (user-owner).
    fake.setLookupEventId("evt-rel");
    const releasedIds = await notifyInTx(fake.tx, "https://app.example.com", {
      eventId: "evt-rel",
      kind: "version_released",
      versionId: "ver-1",
      actorId: "user-owner",
      title: "Version released",
      message: "AST-001 v2 released.",
    });
    expect(releasedIds).toHaveLength(1);
    expect(fake.inserted.find((r) => r.kind === "version_released")?.userId).toBe("user-maker");

    // Enqueue pushes attempt: 1 messages onto env.WORK.
    const sent: unknown[] = [];
    await enqueueNotificationEmails({ WORK: { send: async (body) => void sent.push(body) } }, releasedIds);
    expect(sent).toEqual([{ kind: "notify-email", notificationId: releasedIds[0], attempt: 1 }]);
  });

  it("AC-NOTIF-02.3 records no email (none, not failed) when Resend is not configured", async () => {
    state.rows.clear();
    state.reserveOk = true;
    for (const [i, env] of [{ RESEND_API_KEY: "", RESEND_FROM: "noreply@example.com" }, { RESEND_API_KEY: "test-key", RESEND_FROM: " " }, {}].entries()) {
      const notifId = `01950000-0000-7000-8000-00000000010${i}`;
      state.rows.set(notifId, {
        id: notifId,
        userId: "user-maker",
        kind: "version_rejected",
        emailStatus: "pending",
        payload: { email: { subject: "Rejected", text: "Please fix" } },
      });
      const sends: unknown[] = [];
      const result = await consumeNotificationMessage(
        { DATABASE_URL: "postgres://unused.example/db", ...env },
        { kind: "notify-email", notificationId: notifId, attempt: 1 },
        async (...args) => { sends.push(args); return { ok: true }; },
      );
      expect(result).toEqual({ ack: true });
      expect(sends).toEqual([]);
      expect(state.rows.get(notifId)?.emailStatus).toBe("none");
    }
  });

  it("AC-NOTIF-02.1 retries once on send failure, then records failed", async () => {
    state.rows.clear();
    state.reserveOk = true;
    const notifId = "01950000-0000-7000-8000-000000000001";

    // With configured key: attempt 1 failure marks retryState=queued and schedules attempt 2 at +60s.
    state.rows.set(notifId, {
      id: notifId,
      userId: "user-maker",
      kind: "version_rejected",
      emailStatus: "pending",
      payload: { email: { subject: "Rejected", text: "Please fix" } },
    });
    const queued: Array<{ body: unknown; options?: { delaySeconds?: number } }> = [];
    const retry1 = await consumeNotificationMessage(
      {
        DATABASE_URL: "postgres://unused.example/db",
        RESEND_API_KEY: "test-key",
        RESEND_FROM: "noreply@example.com",
        WORK: { send: async (body, options) => void queued.push({ body, options }) },
      },
      { kind: "notify-email", notificationId: notifId, attempt: 1 },
      async () => ({ ok: false }),
    );
    expect(retry1).toEqual({ ack: true });
    expect(queued).toEqual([{ body: { kind: "notify-email", notificationId: notifId, attempt: 2 }, options: { delaySeconds: 60 } }]);
    expect(state.rows.get(notifId)?.payload.retryState).toBe("queued");

    // Attempt 2 failure marks emailStatus=failed and acks (never retries twice).
    const retry2 = await consumeNotificationMessage(
      { DATABASE_URL: "postgres://unused.example/db", RESEND_API_KEY: "test-key", RESEND_FROM: "noreply@example.com" },
      { kind: "notify-email", notificationId: notifId, attempt: 2 },
      async () => ({ ok: false }),
    );
    expect(retry2).toEqual({ ack: true });
    expect(state.rows.get(notifId)?.emailStatus).toBe("failed");
  });
});
