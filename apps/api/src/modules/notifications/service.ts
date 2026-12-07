import { createInbox } from "./inbox.js";
import type { EmailStatus, NotificationKind } from "@bcai/contracts";
import {
  buildEmail, notificationRecipients, requiresEmail, type EmailContent,
} from "../../../../../packages/domain/src/notifications/index.js";
import { ApiFailure } from "../../errors.js";
import type { SqlExecutor, TransactionalStore } from "../roles/database.js";
import { attemptEmail, type EmailDelivery } from "./email.js";

interface VersionEventBase {
  /** Stable even when the business event is retried. */
  eventId: string;
  versionId: string;
  actorId: string | null;
  title: string;
  message: string;
}

type VersionEvent = VersionEventBase & (
  | { kind: "version_rejected"; comment: string }
  | { kind: "escalation_resolved"; escalatingChecker: string }
  | { kind: Exclude<NotificationKind, "version_rejected" | "escalation_resolved"> }
);

export interface NotificationPayload {
  eventId: string;
  versionId: string;
  title: string;
  message: string;
  targetUrl: string;
  email: EmailContent | null;
}

type VersionContext = {
  assetId: string;
  campaignId: string;
  assetDisplayId: string;
  versionNo: number;
  preparer: string;
  owner: string;
  checkers: string[];
  admins: string[];
};

export interface NotificationDependencies extends EmailDelivery {
  appOrigin: string;
  newId: () => string;
  enqueue: (job: { notificationId: string; attempt: 1 | 2 }, delaySeconds: number) => Promise<void>;
}

function emailFor(event: VersionEvent, versionRef: string, url: string) {
  if (event.kind === "version_rejected") return buildEmail({ kind: event.kind, versionRef, url, comment: event.comment });
  if (event.kind === "version_escalated" || event.kind === "version_released") {
    return buildEmail({ kind: event.kind, versionRef, url });
  }
  return null;
}

export function createNotificationService(db: TransactionalStore, deps: NotificationDependencies) {
  return {
    /**
     * Use the business transaction for notify(), then pass the returned IDs to enqueueAfterCommit().
     * If queue publication fails, the business event and its in-app notifications remain committed.
     */
    async notify(tx: SqlExecutor, event: VersionEvent): Promise<string[]> {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 1))", [event.eventId]);
      const { rows: existing } = await tx.query<{ id: string; emailStatus: EmailStatus }>(`
        SELECT id, email_status AS "emailStatus" FROM notification WHERE payload->>'eventId' = $1`, [event.eventId]);
      if (existing.length) return existing.filter((row) => row.emailStatus === "pending").map((row) => row.id);

      const { rows } = await tx.query<VersionContext>(`
        SELECT a.id AS "assetId", c.id AS "campaignId", a.display_id AS "assetDisplayId",
               v.version_no AS "versionNo", v.prepared_by AS preparer, c.owner_id AS owner,
               ARRAY(SELECT user_id FROM campaign_member WHERE campaign_id = c.id AND role = 'checker') AS checkers,
               ARRAY(SELECT user_id FROM campaign_member WHERE campaign_id = c.id AND role = 'admin') AS admins
        FROM asset_version v JOIN asset a ON a.id = v.asset_id JOIN campaign c ON c.id = a.campaign_id
        WHERE v.id = $1`, [event.versionId]);
      const version = rows[0];
      if (!version) throw new ApiFailure("NOT_FOUND", "Version not found.");
      const recipients = notificationRecipients(event.kind, {
        ...version, escalatingChecker: event.kind === "escalation_resolved" ? event.escalatingChecker : null,
      }, event.actorId);
      if (!recipients.length) return [];

      const targetUrl = `/campaigns/${version.campaignId}/assets/${version.assetId}/versions/${event.versionId}`;
      const versionRef = `${version.assetDisplayId} v${version.versionNo}`;
      const email = emailFor(event, versionRef, `${deps.appOrigin.replace(/\/$/, "")}${targetUrl}`);
      const payload: NotificationPayload = {
        eventId: event.eventId, versionId: event.versionId,
        title: event.title, message: event.message, targetUrl, email,
      };
      const ids = recipients.map(() => deps.newId());
      await tx.query(`
        INSERT INTO notification (id, user_id, kind, payload, email_status)
        SELECT id, user_id, $3, $4, $5 FROM unnest($1::uuid[], $2::uuid[]) AS recipient(id, user_id)
      `, [ids, recipients, event.kind, payload, requiresEmail(event.kind) ? "pending" : "none"]);
      return email ? ids : [];
    },

    async enqueueAfterCommit(ids: readonly string[]) {
      // Callers may retry publication with the same IDs. The sender uses a stable idempotency key.
      return Promise.allSettled(ids.map((notificationId) => deps.enqueue({ notificationId, attempt: 1 }, 0)));
    },

    async deliver({ notificationId, attempt }: { notificationId: string; attempt: 1 | 2 }) {
      const scheduleRetry = await db.transaction(async (tx) => {
        const { rows } = await tx.query<{ email: string; content: EmailContent | null; retryState: string | null }>(`
          SELECT u.email, n.payload->'email' AS content, n.payload->>'retryState' AS "retryState"
          FROM notification n JOIN "user" u ON u.id = n.user_id
          WHERE n.id = $1 AND n.email_status = 'pending' FOR UPDATE OF n`, [notificationId]);
        const row = rows[0];
        if (!row?.content) return false;
        if (attempt === 1 && row.retryState) return row.retryState === "awaiting_queue";
        if (attempt === 2 && row.retryState !== "queued") return false;
        const status = await attemptEmail(
          deps, { ...row.content, to: row.email, idempotencyKey: `notification/${notificationId}` }, attempt,
        );
        if (status === "retry") {
          await tx.query(`UPDATE notification SET payload = payload || '{"retryState":"awaiting_queue"}'::jsonb
            WHERE id = $1`, [notificationId]);
          return true;
        }
        await tx.query("UPDATE notification SET email_status = $2 WHERE id = $1", [notificationId, status]);
        return false;
      });
      if (scheduleRetry) {
        // If publication throws, redelivery of the first job retries only publication.
        await db.transaction(async (tx) => {
          const { rows } = await tx.query(`UPDATE notification SET payload = payload || '{"retryState":"queued"}'::jsonb
            WHERE id = $1 AND email_status = 'pending' AND payload->>'retryState' = 'awaiting_queue' RETURNING id`,
          [notificationId]);
          if (rows.length) await deps.enqueue({ notificationId, attempt: 2 }, 60);
        });
      }
    },

    ...createInbox(db),
  };
}
