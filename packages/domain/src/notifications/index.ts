import type { NotificationKind } from "@bcai/contracts";

interface Recipients {
  preparer: string;
  checkers: readonly string[];
  admins: readonly string[];
  owner: string;
  escalatingChecker: string | null;
}

const recipientsByKind: Record<NotificationKind, (r: Recipients) => readonly (string | null)[]> = {
  version_scored: (r) => [r.preparer, ...r.checkers],
  scoring_failed: (r) => [r.preparer, ...r.admins],
  version_rejected: (r) => [r.preparer],
  version_escalated: (r) => r.admins,
  escalation_resolved: (r) => [r.escalatingChecker],
  version_approved: (r) => r.admins,
  approval_superseded: (r) => r.admins,
  version_released: (r) => [r.owner, r.preparer],
};

export function notificationRecipients(kind: NotificationKind, recipients: Recipients, actor: string | null): string[] {
  return [...new Set(recipientsByKind[kind](recipients))].filter((id): id is string => id !== null && id !== actor);
}

export function requiresEmail(kind: NotificationKind): boolean {
  return kind === "version_rejected" || kind === "version_escalated" || kind === "version_released";
}

type EmailEvent =
  | { kind: "invitation" | "password_reset"; url: string }
  | { kind: "version_rejected"; versionRef: string; url: string; comment: string }
  | { kind: "version_escalated" | "version_released"; versionRef: string; url: string };

export interface EmailContent {
  subject: string;
  text: string;
}

export function buildEmail(event: EmailEvent): EmailContent {
  switch (event.kind) {
    case "invitation":
      return { subject: "Brand Compliance AI invitation", text: `Open your invitation: ${event.url}` };
    case "password_reset":
      return { subject: "Reset your Brand Compliance AI password", text: `Set a new password: ${event.url}` };
    case "version_rejected":
      return { subject: `${event.versionRef} was rejected`, text: `${event.versionRef} was rejected.\n\n${event.comment}\n\n${event.url}` };
    case "version_escalated":
      return { subject: `${event.versionRef} was escalated`, text: `${event.versionRef} needs an Admin review.\n\n${event.url}` };
    case "version_released":
      return { subject: `${event.versionRef} was released`, text: `${event.versionRef} was released.\n\n${event.url}` };
  }
}
