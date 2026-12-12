import { schema, type Db } from "@bcai/db";
import { count, eq, like, sql } from "drizzle-orm";
import { buildEmail } from "../../../../../packages/domain/src/notifications/index.js";
import type { Bindings } from "../../env.js";
import { attemptEmail, createResendSender } from "../notifications/email.js";

interface AccessMailBindings extends Bindings {
  BETTER_AUTH_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  EMAIL_DAILY_CAP?: string;
}

export interface AccessMessage {
  kind: "invitation" | "password_reset";
  id: string;
  to: string;
  url: string;
}
export type SendAccessLink = (message: AccessMessage) => Promise<boolean>;

export function accessOrigin(env: AccessMailBindings, requestUrl: string) {
  return new URL(env?.BETTER_AUTH_URL ?? requestUrl).origin;
}

export async function deliverAccessLink(message: AccessMessage, send?: SendAccessLink) {
  const sent = send ? await send(message).catch(() => false) : false;
  return sent ? "sent" as const : "failed" as const;
}

/** The existing verification table stores only expiring quota reservations, never recipients or links. */
export function reserveEmailAttempt(db: Db, maximum: number, now: Date, attemptKey: string) {
  const day = now.toISOString().slice(0, 10);
  const prefix = "email-budget/resend/" + day + "/";
  const expiresAt = new Date(Date.parse(day + "T00:00:00.000Z") + 86400000).toISOString();
  const identifier = prefix + attemptKey;

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${prefix}, 0))`);
    const [{ total } = { total: 0 }] = await tx.select({ total: count() }).from(schema.verification)
      .where(like(schema.verification.identifier, prefix + "%"));
    if (total >= maximum) return false;
    const [existing] = await tx.select({ id: schema.verification.id }).from(schema.verification)
      .where(eq(schema.verification.identifier, identifier)).limit(1);
    if (existing) return false;
    await tx.insert(schema.verification).values({ identifier, value: "reserved", expiresAt });
    return true;
  });
}

export function createAccessMailer(db: Db, env: AccessMailBindings, now: Date): SendAccessLink | undefined {
  if (!env?.RESEND_API_KEY || !env.RESEND_FROM || !env.BETTER_AUTH_URL) return undefined;
  const origin = new URL(env.BETTER_AUTH_URL).origin;
  if (!origin.startsWith("https://")) return undefined;
  const requestedCap = Number(env.EMAIL_DAILY_CAP ?? 80);
  const cap = Number.isSafeInteger(requestedCap) && requestedCap > 0 ? requestedCap : 80;
  const delivery = {
    reserve: (key: string) => reserveEmailAttempt(db, cap, now, key),
    send: createResendSender({
      apiKey: env.RESEND_API_KEY,
      from: env.RESEND_FROM,
      fetch: (url, request) => fetch(url, { ...request, signal: AbortSignal.timeout(5000) }),
    }),
  };

  return async (message) => {
    if (new URL(message.url).origin !== origin) return false;
    const result = await attemptEmail(delivery, {
      ...buildEmail({ kind: message.kind, url: message.url }),
      to: message.to,
      idempotencyKey: message.kind + "/" + message.id,
    }, 1);
    return result === "sent";
  };
}
