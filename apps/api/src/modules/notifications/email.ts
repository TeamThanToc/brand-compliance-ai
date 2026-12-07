import type { EmailContent } from "../../../../../packages/domain/src/notifications/index.js";

export interface OutgoingEmail extends EmailContent {
  idempotencyKey: string;
  to: string;
}

interface EmailFetch {
  (url: string, request: { method: "POST"; headers: Record<string, string>; body: string }): Promise<{ ok: boolean }>;
}

export function createResendSender(config: { apiKey: string; from: string; fetch: EmailFetch }) {
  return async (email: OutgoingEmail): Promise<boolean> => {
    const response = await config.fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": email.idempotencyKey,
      },
      body: JSON.stringify({ from: config.from, to: [email.to], subject: email.subject, text: email.text }),
    });
    return response.ok;
  };
}

export interface EmailDelivery {
  /** Atomically reserves budget by attempt key, including retries and access emails. */
  reserve: (attemptKey: string) => Promise<boolean>;
  send: (email: OutgoingEmail) => Promise<boolean>;
}

export async function attemptEmail(
  delivery: EmailDelivery, email: OutgoingEmail, attempt: 1 | 2,
): Promise<"sent" | "retry" | "failed"> {
  if (!(await delivery.reserve(`${email.idempotencyKey}/${attempt}`))) return "failed";
  const sent = await delivery.send(email).catch(() => false);
  return sent ? "sent" : attempt === 1 ? "retry" : "failed";
}
