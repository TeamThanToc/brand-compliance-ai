// Owner: M5 (Ownership.md). Transactional in-app notifications and Resend email queue consumer (FR-NOTIF-01, FR-NOTIF-02).
import { createDb, schema, uuidv7, type Db } from "@bcai/db";
import type { EmailStatus, NotificationKind } from "@bcai/contracts";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { buildEmail, notificationRecipients, requiresEmail, type EmailContent } from "../../../../../packages/domain/src/notifications/index.js";
import type { Bindings } from "../../env.js";
import { reserveEmailAttempt } from "../auth/access-mail.js";
import { createResendSender } from "./email.js";

const { asset, assetVersion, campaign, campaignMember, notification, user } = schema;

type Tx = Pick<Db, "select" | "insert" | "update">;

const NotificationWorkSchema = z.object({
  kind: z.literal("notify-email"),
  notificationId: z.uuid(),
  attempt: z.union([z.literal(1), z.literal(2)]),
});

export type NotificationWork = z.infer<typeof NotificationWorkSchema>;

export function readNotificationMessage(body: unknown): NotificationWork | undefined {
  const parsed = NotificationWorkSchema.safeParse(body);
  return parsed.success ? parsed.data : undefined;
}

export type VersionNotifyEvent =
  | { eventId: string; kind: "version_scored" | "scoring_failed" | "version_approved" | "version_escalated" | "version_released"; versionId: string; actorId: string | null; title: string; message: string }
  | { eventId: string; kind: "version_rejected"; versionId: string; actorId: string | null; title: string; message: string; comment: string }
  | { eventId: string; kind: "escalation_resolved"; versionId: string; actorId: string | null; title: string; message: string; escalatingChecker: string };

function emailFor(event: VersionNotifyEvent, versionRef: string, url: string): EmailContent | null {
  if (event.kind === "version_rejected") return buildEmail({ kind: "version_rejected", versionRef, url, comment: event.comment });
  if (event.kind === "version_escalated" || event.kind === "version_released") return buildEmail({ kind: event.kind, versionRef, url });
  return null;
}

/** Inserts in-app notification rows inside the caller's transaction and returns IDs requiring async email delivery. */
export async function notifyInTx(tx: Tx, appOrigin: string, event: VersionNotifyEvent): Promise<string[]> {
  const existing = await tx.select({ id: notification.id, emailStatus: notification.emailStatus })
    .from(notification)
    .where(sql`${notification.payload}->>'eventId' = ${event.eventId}`);
  if (existing.length > 0) {
    return existing.filter((row) => row.emailStatus === "pending").map((row) => row.id);
  }

  const [ctx] = await tx.select({
    assetId: asset.id,
    campaignId: campaign.id,
    assetDisplayId: asset.displayId,
    versionNo: assetVersion.versionNo,
    preparer: assetVersion.preparedBy,
    owner: campaign.ownerId,
  })
    .from(assetVersion)
    .innerJoin(asset, eq(asset.id, assetVersion.assetId))
    .innerJoin(campaign, eq(campaign.id, asset.campaignId))
    .where(eq(assetVersion.id, event.versionId));
  if (!ctx) return [];

  const members = await tx.select({ userId: campaignMember.userId, role: campaignMember.role })
    .from(campaignMember)
    .where(eq(campaignMember.campaignId, ctx.campaignId));
  const checkers = members.filter((m) => m.role === "checker").map((m) => m.userId);
  const admins = members.filter((m) => m.role === "admin").map((m) => m.userId);

  const recipients = notificationRecipients(event.kind, {
    preparer: ctx.preparer,
    owner: ctx.owner,
    checkers,
    admins,
    escalatingChecker: event.kind === "escalation_resolved" ? event.escalatingChecker : null,
  }, event.actorId);
  if (recipients.length === 0) return [];

  const base = `/campaigns/${ctx.campaignId}/assets/${ctx.assetId}/versions/${event.versionId}`;
  const targetUrl = event.kind === "version_escalated" || event.kind === "escalation_resolved" ? `${base}/review` : base;
  const fullUrl = `${appOrigin.replace(/\/$/, "")}${targetUrl}`;
  const versionRef = `${ctx.assetDisplayId} v${ctx.versionNo}`;
  const email = emailFor(event, versionRef, fullUrl);
  const needsEmail = requiresEmail(event.kind) && email !== null;
  const emailStatus: EmailStatus = needsEmail ? "pending" : "none";
  const ids = recipients.map(() => uuidv7());

  await tx.insert(notification).values(recipients.map((userId, index) => ({
    id: ids[index]!,
    userId,
    kind: event.kind as NotificationKind,
    emailStatus,
    payload: {
      eventId: event.eventId,
      versionId: event.versionId,
      title: event.title,
      message: event.message,
      targetUrl,
      email,
    },
  })));
  return needsEmail ? ids : [];
}

export async function enqueueNotificationEmails(env: Bindings | undefined, emailIds: readonly string[]): Promise<void> {
  if (!env?.WORK || emailIds.length === 0) return;
  await Promise.allSettled(
    emailIds.map((notificationId) => env.WORK!.send({ kind: "notify-email", notificationId, attempt: 1 })),
  );
}

interface MailBindings extends Bindings {
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  EMAIL_DAILY_CAP?: string;
}

export async function consumeNotificationMessage(
  env: MailBindings,
  msg: NotificationWork,
  fetchImpl?: (url: string, init: { method: "POST"; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean }>,
): Promise<{ ack: true } | { ack: false; retryDelaySeconds: number }> {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = createDb(env.DATABASE_URL);
  try {
    const [row] = await db.select({
      id: notification.id,
      emailStatus: notification.emailStatus,
      payload: notification.payload,
      email: user.email,
    })
      .from(notification)
      .innerJoin(user, eq(user.id, notification.userId))
      .where(and(eq(notification.id, msg.notificationId), eq(notification.emailStatus, "pending")));

    if (!row) return { ack: true };
    const payload = (row.payload ?? {}) as { email?: EmailContent | null; retryState?: string };
    const content = payload.email;
    if (!content) {
      await db.update(notification).set({ emailStatus: "failed" }).where(eq(notification.id, msg.notificationId));
      return { ack: true };
    }
    if (msg.attempt === 1 && payload.retryState) return { ack: true };
    if (msg.attempt === 2 && payload.retryState !== "queued") return { ack: true };

    const apiKey = env.RESEND_API_KEY?.trim();
    const from = env.RESEND_FROM?.trim();
    if (!apiKey || !from) {
      // Email is not configured: nothing is attempted, so the status is none, not failed (ADR-066, FR-NOTIF-02).
      await db.update(notification).set({ emailStatus: "none" }).where(eq(notification.id, msg.notificationId));
      return { ack: true };
    }

    const requestedCap = Number(env.EMAIL_DAILY_CAP ?? 80);
    const cap = Number.isSafeInteger(requestedCap) && requestedCap > 0 ? requestedCap : 80;
    const reserved = await reserveEmailAttempt(db, cap, new Date(), `notification/${msg.notificationId}/${msg.attempt}`);
    if (!reserved) {
      await db.update(notification).set({ emailStatus: "failed" }).where(eq(notification.id, msg.notificationId));
      return { ack: true };
    }

    const send = createResendSender({
      apiKey,
      from,
      fetch: fetchImpl ?? ((url, request) => fetch(url, { ...request, signal: AbortSignal.timeout(5000) })),
    });
    const sent = await send({ ...content, to: row.email, idempotencyKey: `notification/${msg.notificationId}` }).catch(() => false);
    if (sent) {
      await db.update(notification).set({ emailStatus: "sent" }).where(eq(notification.id, msg.notificationId));
      return { ack: true };
    }
    if (msg.attempt === 1) {
      await db.update(notification).set({
        payload: sql`${notification.payload} || '{"retryState":"queued"}'::jsonb`,
      }).where(eq(notification.id, msg.notificationId));
      if (env.WORK) {
        await env.WORK.send({ kind: "notify-email", notificationId: msg.notificationId, attempt: 2 }, { delaySeconds: 60 }).catch(() => undefined);
        return { ack: true };
      }
      return { ack: false, retryDelaySeconds: 60 };
    }
    await db.update(notification).set({ emailStatus: "failed" }).where(eq(notification.id, msg.notificationId));
    return { ack: true };
  } finally {
    await close();
  }
}
