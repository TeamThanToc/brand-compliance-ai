// Owner: M6 (Ownership.md) for users and reset links (FR-AUTH-04, SCR-25), Leader for operations
// (FR-OPS-01, 03; SCR-24). Prototype stand-in; the deep check times are simulated.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { call, fail, nextId, nowIso, record, requireOrgAdmin, requireUser } from "./core";

const mask = (email: string) => {
  const [name, domain] = email.split("@");
  return `${name![0]}***@${domain}`;
};

export const adminMock: Pick<DataAccessClient, "getAiUsageStatus" | "runDeepHealthCheck" | "listUsers" | "issuePasswordResetLink"> = {
  getAiUsageStatus: () =>
    call((s) => {
      requireOrgAdmin(s, requireUser(s), "AI_USAGE_VIEW");
      const today = s.aiUsage.today;
      const last7Days = [today, ...s.aiUsage.last7Days.filter((d) => d.day !== today.day)].slice(0, 7);
      return { today, quotaReached: today.calls >= today.dailyCap, last7Days };
    }),

  runDeepHealthCheck: () =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "HEALTH_DEEP");
      const ms = (base: number) => Math.round(base + Math.random() * base * 0.6);
      const res = {
        ok: true,
        checkedAt: nowIso(),
        checks: {
          database: { ok: true, latencyMs: ms(38) },
          r2: { ok: true, latencyMs: ms(54) },
          llmProvider: { ok: true, provider: s.aiUsage.today.provider, latencyMs: ms(610) },
        },
      };
      record(s, u, "HEALTH_DEEP_CHECKED", { detail: { ok: res.ok } });
      return res;
    }, 900),

  listUsers: () =>
    call((s) => {
      requireOrgAdmin(s, requireUser(s), "USERS_VIEW");
      return [...s.users].sort((a, b) => a.displayName.localeCompare(b.displayName));
    }),

  issuePasswordResetLink: (userId) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "PASSWORD_RESET_ISSUE");
      const target = s.users.find((x) => x.id === userId);
      if (!target) fail("NOT_FOUND");
      const token = `rst_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 8)}`;
      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
      // Earlier unused links of this user stop working.
      for (const r of s.passwordResets) if (r.userId === userId && !r.usedAt) r.expiresAt = nowIso();
      s.passwordResets.push({
        id: nextId(s, "rst"),
        userId,
        emailMasked: mask(target.email),
        tokenPreview: token,
        expiresAt,
        usedAt: null,
        issuedBy: u.id,
        emailStatus: "sent",
        createdAt: nowIso(),
      });
      record(s, u, "PASSWORD_RESET_ISSUED", { detail: { userId, userName: target.displayName } });
      return { resetUrl: `${location.origin}/reset-password/${token}`, expiresAt, emailStatus: "sent" as const };
    }),
};
