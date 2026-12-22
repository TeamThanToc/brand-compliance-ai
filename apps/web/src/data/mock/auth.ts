// Owner: M6 (Ownership.md). Prototype stand-in for the auth routes (FR-AUTH-01 … 04, SCR-01 … 03).
// The real API uses Better Auth with an HttpOnly cookie; here the session is the signed-in user id.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { Invitation, Role, SessionUser, User } from "@bcai/contracts";
import { NOTICES } from "../../lib/copy";
import type { MockState } from "./db";
import { call, campaignRolesOf, fail, nextId, nowIso, record } from "./core";

const COMMON_PASSWORDS = ["password1234", "123456789012", "qwertyuiop12", "letmein12345", "iloveyou1234", "nerafinance1"];
const WINDOW_MS = 15 * 60 * 1000;

/** Password policy (FR-AUTH-03): 12–128 characters, not the email, not a common password. */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < 12) return "Use at least 12 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (password.toLowerCase() === email.toLowerCase()) return "The password cannot be your email address.";
  if (COMMON_PASSWORDS.includes(password.toLowerCase())) return "This password is too common. Choose another.";
  return null;
}

export function sessionOf(s: MockState, user: User): SessionUser {
  return { user, campaignRoles: campaignRolesOf(s, user.id) };
}

function invitationState(inv: Invitation): "valid" | "accepted" | "revoked" | "expired" {
  if (inv.acceptedAt) return "accepted";
  if (inv.revokedAt) return "revoked";
  if (new Date(inv.expiresAt).getTime() < Date.now()) return "expired";
  return "valid";
}

function findInvitation(s: MockState, token: string): Invitation {
  const inv = s.invitations.find((i) => i.tokenPreview === token);
  if (!inv || invitationState(inv) !== "valid") fail("VALIDATION_FAILED", NOTICES.invitationInvalid);
  return inv;
}

function findReset(s: MockState, token: string) {
  const r = s.passwordResets.find((x) => x.tokenPreview === token);
  if (!r || r.usedAt || new Date(r.expiresAt).getTime() < Date.now()) fail("VALIDATION_FAILED", NOTICES.resetInvalid);
  return r;
}

export const authMock: Pick<
  DataAccessClient,
  "getSession" | "signIn" | "signOut" | "getInvitation" | "acceptInvitation" | "validateResetToken" | "resetPassword"
> = {
  getSession: () =>
    call((s) => {
      const u = s.users.find((x) => x.id === s.session.userId);
      return u ? sessionOf(s, u) : null;
    }, 60),

  signIn: ({ email, password }) =>
    call((s) => {
      const now = Date.now();
      if (s.session.lockedUntil && new Date(s.session.lockedUntil).getTime() > now) fail("RATE_LIMITED", NOTICES.signInRateLimited);
      const user = s.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
      if (!user || s.passwords[user.id] !== password) {
        s.session.failedSignIns += 1;
        if (s.session.failedSignIns >= 5) {
          s.session.lockedUntil = new Date(now + WINDOW_MS).toISOString();
          s.session.failedSignIns = 0;
        }
        fail("VALIDATION_FAILED", NOTICES.signInCredentials);
      }
      s.session = { userId: user.id, failedSignIns: 0, lockedUntil: null };
      record(s, user, "SIGNED_IN", {});
      return sessionOf(s, user);
    }, 450),

  signOut: () =>
    call((s) => {
      const u = s.users.find((x) => x.id === s.session.userId);
      if (u) record(s, u, "SIGNED_OUT", {});
      s.session.userId = null;
    }, 120),

  getInvitation: (token) =>
    call((s) => {
      const inv = findInvitation(s, token);
      return { ...inv, accountExists: s.users.some((u) => u.email.toLowerCase() === inv.email.toLowerCase()) };
    }),

  acceptInvitation: ({ token, displayName, password }) =>
    call((s) => {
      const inv = findInvitation(s, token);
      let user = s.users.find((u) => u.email.toLowerCase() === inv.email.toLowerCase());
      if (user) {
        // An existing account joins by its own session and keeps its password (ADR-067).
        if (password !== undefined || displayName !== undefined) fail("VALIDATION_FAILED", NOTICES.invitationExistingAccount);
        if (s.session.userId !== user.id) fail("FORBIDDEN", NOTICES.invitationExistingAccount);
      } else {
        if (!displayName?.trim()) fail("VALIDATION_FAILED", "Enter your display name.");
        if (password === undefined) fail("VALIDATION_FAILED", "Choose a password.");
        const problem = passwordProblem(password, inv.email);
        if (problem) fail("VALIDATION_FAILED", problem);
        user = { id: nextId(s, "usr"), displayName: displayName.trim(), email: inv.email, orgRole: "member", createdAt: nowIso() };
        s.users.push(user);
        s.passwords[user.id] = password;
      }
      const m = s.memberships.find((x) => x.campaignId === inv.campaignId && x.userId === user.id);
      if (m) m.roles = [...new Set<Role>([...m.roles, ...inv.roles])];
      else s.memberships.push({ campaignId: inv.campaignId, userId: user.id, roles: [...inv.roles], grantedBy: inv.createdBy, createdAt: nowIso() });
      inv.acceptedAt = nowIso();
      s.session = { userId: user.id, failedSignIns: 0, lockedUntil: null };
      record(s, user, "INVITATION_ACCEPTED", { campaignId: inv.campaignId, detail: { invitationId: inv.id, roles: inv.roles } });
      return sessionOf(s, user);
    }, 500),

  validateResetToken: (token) =>
    call((s) => {
      const r = s.passwordResets.find((x) => x.tokenPreview === token);
      if (!r) fail("NOT_FOUND", NOTICES.resetInvalid);
      const valid = !r.usedAt && new Date(r.expiresAt).getTime() >= Date.now();
      return { valid, emailMasked: r.emailMasked, expiresAt: r.expiresAt };
    }),

  resetPassword: ({ token, password }) =>
    call((s) => {
      const r = findReset(s, token);
      const user = s.users.find((u) => u.id === r.userId);
      if (!user) fail("NOT_FOUND");
      const problem = passwordProblem(password, user.email);
      if (problem) fail("VALIDATION_FAILED", problem);
      s.passwords[user.id] = password;
      r.usedAt = nowIso();
      // All of the user's sessions end (AC-AUTH-04.1).
      if (s.session.userId === user.id) s.session.userId = null;
      record(s, user, "PASSWORD_RESET", { detail: { resetId: r.id } });
    }, 450),
};
