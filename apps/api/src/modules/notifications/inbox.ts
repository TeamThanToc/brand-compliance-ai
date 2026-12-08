import type { Notification } from "@bcai/contracts";
import { ApiFailure } from "../../errors.js";
import type { SqlExecutor } from "../roles/database.js";
import { z } from "zod";
import type { NotificationPayload } from "./service.js";

type NotificationRow = Pick<Notification, "id" | "userId" | "kind" | "emailStatus"> & {
  payload: NotificationPayload;
  createdAt: string | Date;
  readAt: string | Date | null;
};

const columns = `id, user_id AS "userId", kind, payload,
  created_at AS "createdAt", read_at AS "readAt", email_status AS "emailStatus"`;

function format(row: NotificationRow): Notification {
  const { id, userId, kind, payload, createdAt, readAt, emailStatus } = row;
  return {
    id, userId, kind, emailStatus,
    title: payload.title, message: payload.message, versionId: payload.versionId, targetUrl: payload.targetUrl,
    createdAt: new Date(createdAt).toISOString(), readAt: readAt ? new Date(readAt).toISOString() : null,
  };
}

export function createInbox(db: SqlExecutor) {
  return {
    async list(session: { userId: string }) {
      const { rows } = await db.query<NotificationRow>(`
        SELECT ${columns} FROM notification WHERE user_id = $1 ORDER BY created_at DESC, id DESC`, [session.userId]);
      return { items: rows.map(format), unreadCount: rows.filter((row) => row.readAt === null).length };
    },

    async markRead(session: { userId: string }, notificationId: string) {
      if (!z.uuid().safeParse(notificationId).success) throw new ApiFailure("NOT_FOUND");
      const { rows } = await db.query<NotificationRow>(`
        UPDATE notification SET read_at = coalesce(read_at, now())
        WHERE id = $1 AND user_id = $2 RETURNING ${columns}`, [notificationId, session.userId]);
      if (!rows[0]) throw new ApiFailure("NOT_FOUND", "Notification not found.");
      return format(rows[0]);
    },
  };
}
