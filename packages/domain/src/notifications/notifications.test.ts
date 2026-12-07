import { expect, it } from "vitest";
import type { NotificationKind } from "@bcai/contracts";
import { buildEmail, notificationRecipients, requiresEmail } from "./index.js";

it("AC-NOTIF-01.1 selects the exact recipients for every event and excludes its actor", () => {
  const context = {
    preparer: "maker", checkers: ["checker", "maker"], admins: ["admin", "owner"],
    owner: "owner", escalatingChecker: "checker",
  };
  const cases: Record<NotificationKind, { actor: string | null; recipients: string[] }> = {
    version_scored: { actor: null, recipients: ["maker", "checker"] },
    scoring_failed: { actor: null, recipients: ["maker", "admin", "owner"] },
    version_rejected: { actor: "checker", recipients: ["maker"] },
    version_escalated: { actor: "checker", recipients: ["admin", "owner"] },
    escalation_resolved: { actor: "admin", recipients: ["checker"] },
    version_approved: { actor: "checker", recipients: ["admin", "owner"] },
    approval_superseded: { actor: "admin", recipients: ["owner"] },
    version_released: { actor: "owner", recipients: ["maker"] },
  };
  for (const [kind, { actor, recipients }] of Object.entries(cases)) {
    expect(notificationRecipients(kind as NotificationKind, context, actor)).toEqual(recipients);
  }
});

it("AC-NOTIF-02.2 includes the version id, rejection comment and app link in a plain-text email", () => {
  const rejected = {
    kind: "version_rejected", versionRef: "AS-101 v2", comment: "Please adjust the headline.",
    url: "https://example.com/campaigns/c1/assets/a1/versions/v2",
    artwork: "private.pdf", claimText: "Private claim",
  } as const;
  const message = buildEmail(rejected);
  expect(message.text).toContain(rejected.versionRef);
  expect(message.text).toContain(rejected.comment);
  expect(message.text).toContain(rejected.url);
  expect(message.text).not.toContain(rejected.artwork);
  expect(message.text).not.toContain(rejected.claimText);
  expect(requiresEmail("version_approved")).toBe(false);
  expect(requiresEmail("version_escalated")).toBe(true);
});
