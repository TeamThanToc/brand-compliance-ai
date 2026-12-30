import { deliverAccessLink, type SendAccessLink } from "./access-mail.js";
import { lockSignInEmail } from "./rate-limit.js";
import { InvitationSchema, RoleSchema, SessionUserSchema, UserSchema, type Role } from "@bcai/contracts";
import { schema, type Db } from "@bcai/db";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { isUsableLink, newLinkToken, passwordProblem, tokenHash } from "../../../../../packages/domain/src/auth/one-time-links.js";
import type { Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";

type AuthQuery = Pick<Db, "select" | "insert" | "update" | "delete">;
type Invitation = typeof schema.invitation.$inferSelect;
type PasswordHash = (password: string) => Promise<string>;
const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (value: string) => new Date(value).toISOString();

export async function readSessionUser(db: AuthQuery, userId: string) {
  const rows = await db.select({
    user: {
      id: schema.user.id, displayName: schema.user.displayName, email: schema.user.email,
      orgRole: schema.user.orgRole, createdAt: schema.user.createdAt,
    },
    membership: { campaignId: schema.campaignMember.campaignId, role: schema.campaignMember.role },
  }).from(schema.user)
    .leftJoin(schema.campaignMember, eq(schema.user.id, schema.campaignMember.userId))
    .where(eq(schema.user.id, userId));
  const user = rows[0]?.user;
  if (!user) throw new ApiFailure("NOT_FOUND");
  const campaignRoles = new Map<string, Role[]>();
  for (const { membership } of rows) {
    if (!membership) continue;
    const current = campaignRoles.get(membership.campaignId) ?? [];
    current.push(membership.role);
    campaignRoles.set(membership.campaignId, current);
  }
  return SessionUserSchema.parse({
    user: { ...user, createdAt: iso(user.createdAt) },
    campaignRoles: Object.fromEntries(campaignRoles),
  });
}

export async function listAdminUsers(db: AuthQuery) {
  const users = await db.select({
    id: schema.user.id, displayName: schema.user.displayName, email: schema.user.email,
    orgRole: schema.user.orgRole, createdAt: schema.user.createdAt,
  }).from(schema.user).orderBy(asc(schema.user.displayName), asc(schema.user.id));
  return users.map((user) => UserSchema.parse({ ...user, createdAt: iso(user.createdAt) }));
}

function publicInvitation(invitation: Invitation, campaignName: string, token: string) {
  return InvitationSchema.parse({
    ...invitation,
    campaignName,
    tokenPreview: token.slice(0, 8),
    expiresAt: iso(invitation.expiresAt),
    createdAt: iso(invitation.createdAt),
    acceptedAt: invitation.acceptedAt && iso(invitation.acceptedAt),
    revokedAt: invitation.revokedAt && iso(invitation.revokedAt),
  });
}

async function allowInvite(db: AuthQuery, actor: Session, campaignId: string) {
  if (actor.orgRole === "org_admin") return;
  const [admin] = await db.select().from(schema.campaignMember).where(and(
    eq(schema.campaignMember.userId, actor.userId),
    eq(schema.campaignMember.campaignId, campaignId),
    eq(schema.campaignMember.role, "admin"),
  ));
  if (!admin) throw new ApiFailure("FORBIDDEN");
}

export async function createInvitation(
  db: Db,
  actor: Session,
  campaignId: string,
  input: { email: string; roles: Invitation["roles"] },
  origin: string,
  now: Date,
  requestId: string,
  send?: SendAccessLink,
) {
  await allowInvite(db, actor, campaignId);
  const [campaign] = await db.select({ name: schema.campaign.name, status: schema.campaign.status }).from(schema.campaign).where(eq(schema.campaign.id, campaignId));
  if (!campaign) throw new ApiFailure("NOT_FOUND");
  // An archived campaign is read-only (FR-CAMP-02); members.ts refuses role changes the same way.
  if (campaign.status === "archived") throw new ApiFailure("CAMPAIGN_INACTIVE", "This campaign is archived.");
  const token = newLinkToken();
  const roles = [...new Set(input.roles)];
  // The invitation and its history row commit together (FR-HIST-01); the email goes out after the commit.
  const invitation = await db.transaction(async (tx) => {
    const [row] = await tx.insert(schema.invitation).values({
      campaignId,
      email: input.email.toLowerCase(),
      roles,
      tokenHash: await tokenHash(token),
      expiresAt: new Date(now.getTime() + 7 * DAY_MS).toISOString(),
      createdBy: actor.userId,
      emailStatus: "failed",
    }).returning();
    if (!row) throw new ApiFailure("INTERNAL");
    await tx.insert(schema.auditEvent).values({
      action: "INVITATION_CREATED", outcome: "ok", actorId: actor.userId,
      actorRoles: [actor.orgRole === "org_admin" ? "org_admin" : "admin"],
      requestId, campaignId, detail: { invitationId: row.id, roles },
    });
    return row;
  });
  const inviteUrl = new URL("/invite/" + token, origin).href;
  const emailStatus = await deliverAccessLink({ kind: "invitation", id: invitation.id, to: invitation.email, url: inviteUrl }, send);
  if (emailStatus === "sent") await db.update(schema.invitation).set({ emailStatus }).where(eq(schema.invitation.id, invitation.id));
  return { invitation: publicInvitation({ ...invitation, emailStatus }, campaign.name, token), inviteUrl };
}

function requireInvitation(invitation: Invitation | undefined, now: Date): Invitation {
  if (!invitation || !isUsableLink(invitation.expiresAt, invitation.acceptedAt, invitation.revokedAt, now)) {
    throw new ApiFailure("NOT_FOUND", "This invitation is invalid or has expired.");
  }
  return invitation;
}

export async function readInvitation(db: Db, token: string, now: Date) {
  const [row] = await db.select({ invitation: schema.invitation, name: schema.campaign.name }).from(schema.invitation)
    .innerJoin(schema.campaign, eq(schema.campaign.id, schema.invitation.campaignId))
    .where(eq(schema.invitation.tokenHash, await tokenHash(token)));
  const invitation = requireInvitation(row?.invitation, now);
  const [account] = await db.select({ id: schema.user.id }).from(schema.user)
    .where(eq(sql<string>`lower(${schema.user.email})`, invitation.email.toLowerCase())).limit(1);
  return { ...publicInvitation(invitation, row!.name, token), accountExists: Boolean(account) };
}

const EXISTING_ACCOUNT = "This email already has an account. Sign in with your current password, then join the campaign.";

function enforcePassword(password: string, email: string) {
  if (passwordProblem(password, email)) throw new ApiFailure("VALIDATION_FAILED", "Choose a password that meets the password policy.");
}

export async function acceptInvitation(
  db: Db,
  token: string,
  input: { displayName?: string; password?: string },
  now: Date,
  requestId: string,
  hashPassword: PasswordHash,
  sessionUserId: string | null,
) {
  const hash = await tokenHash(token);
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(schema.invitation).where(eq(schema.invitation.tokenHash, hash)).for("update");
    const invitation = requireInvitation(row, now);
    const roles = RoleSchema.array().min(1).parse(invitation.roles);
    const email = invitation.email.toLowerCase();

    const [existing] = await tx.select().from(schema.user).where(eq(sql<string>`lower(${schema.user.email})`, email)).limit(1);
    let user = existing;
    if (user) {
      // The account keeps its password: a new one sent with an invitation is refused rather than ignored,
      // and joining needs that account's own session, so a forwarded link cannot join or take it over (ADR-067).
      if (input.password !== undefined || input.displayName !== undefined) throw new ApiFailure("VALIDATION_FAILED", EXISTING_ACCOUNT);
      if (sessionUserId !== user.id) throw new ApiFailure("FORBIDDEN", EXISTING_ACCOUNT);
    } else {
      const displayName = input.displayName?.trim();
      if (!displayName || input.password === undefined) throw new ApiFailure("VALIDATION_FAILED", "Enter a display name and a password.");
      enforcePassword(input.password, invitation.email);
      const [inserted] = await tx.insert(schema.user).values({
        name: displayName, displayName, email, emailVerified: true,
      }).onConflictDoNothing({ target: schema.user.email }).returning();
      // Another request made this account a moment ago: it is now an existing account, joined by sign-in.
      if (!inserted) throw new ApiFailure("VALIDATION_FAILED", EXISTING_ACCOUNT);
      await tx.insert(schema.account).values({
        userId: inserted.id,
        accountId: inserted.id,
        providerId: "credential",
        password: await hashPassword(input.password),
      });
      user = inserted;
    }
    if (!user) throw new ApiFailure("INTERNAL");
    await tx.insert(schema.campaignMember).values(roles.map((role) => ({
      campaignId: invitation.campaignId,
      userId: user.id,
      role,
      grantedBy: invitation.createdBy,
    }))).onConflictDoNothing();
    await tx.update(schema.invitation).set({ acceptedAt: now.toISOString() }).where(eq(schema.invitation.id, invitation.id));
    await tx.insert(schema.auditEvent).values({
      action: "INVITATION_ACCEPTED", outcome: "ok", actorId: user.id, actorRoles: roles,
      requestId, campaignId: invitation.campaignId, detail: { invitationId: invitation.id, roles },
    });
    return readSessionUser(tx, user.id);
  });
}

export async function issueResetLink(db: Db, actor: Session, userId: string, origin: string, now: Date, send?: SendAccessLink) {
  if (actor.orgRole !== "org_admin") throw new ApiFailure("FORBIDDEN");
  const [user] = await db.select({ id: schema.user.id, email: schema.user.email }).from(schema.user).where(eq(schema.user.id, userId));
  if (!user) throw new ApiFailure("NOT_FOUND");
  const token = newLinkToken();
  const expiresAt = new Date(now.getTime() + DAY_MS).toISOString();
  const reset = await db.transaction(async (tx) => {
    // Only the newest link works: an older unused one is ended, so a forwarded or leaked link cannot
    // reset the password after a newer one was issued (FR-AUTH-04, single use).
    await endOpenResetLinks(tx, userId, now);
    const [row] = await tx.insert(schema.passwordReset).values({
      userId, issuedBy: actor.userId, tokenHash: await tokenHash(token), expiresAt, emailStatus: "failed",
    }).returning({ id: schema.passwordReset.id });
    if (!row) throw new ApiFailure("INTERNAL");
    return row;
  });
  const resetUrl = new URL("/reset-password/" + token, origin).href;
  const emailStatus = await deliverAccessLink({ kind: "password_reset", id: reset.id, to: user.email, url: resetUrl }, send);
  if (emailStatus === "sent") await db.update(schema.passwordReset).set({ emailStatus }).where(eq(schema.passwordReset.id, reset.id));
  return { resetUrl, expiresAt, emailStatus };
}

/** Marks every unused reset link of the user as used, so none of them can set a password any more. */
async function endOpenResetLinks(tx: AuthQuery, userId: string, now: Date) {
  await tx.update(schema.passwordReset).set({ usedAt: now.toISOString() })
    .where(and(eq(schema.passwordReset.userId, userId), isNull(schema.passwordReset.usedAt)));
}

function masked(email: string) {
  const [local, domain] = email.split("@");
  return (local?.at(0) ?? "") + "***@" + (domain ?? "");
}

export async function validateResetLink(db: Db, token: string, now: Date) {
  const [row] = await db.select({ reset: schema.passwordReset, email: schema.user.email }).from(schema.passwordReset)
    .innerJoin(schema.user, eq(schema.user.id, schema.passwordReset.userId))
    .where(eq(schema.passwordReset.tokenHash, await tokenHash(token)));
  if (!row || !isUsableLink(row.reset.expiresAt, row.reset.usedAt, null, now)) {
    throw new ApiFailure("NOT_FOUND", "This reset link is invalid or has expired.");
  }
  return { valid: true, emailMasked: masked(row.email), expiresAt: iso(row.reset.expiresAt) };
}

export async function applyPasswordReset(db: Db, token: string, password: string, now: Date, hashPassword: PasswordHash) {
  const hash = await tokenHash(token);
  await db.transaction(async (tx) => {
    const [reset] = await tx.select().from(schema.passwordReset).where(eq(schema.passwordReset.tokenHash, hash)).for("update");
    if (!reset || !isUsableLink(reset.expiresAt, reset.usedAt, null, now)) {
      throw new ApiFailure("NOT_FOUND", "This reset link is invalid or has expired.");
    }
    const [user] = await tx.select().from(schema.user).where(eq(schema.user.id, reset.userId));
    if (!user) throw new ApiFailure("NOT_FOUND");
    await lockSignInEmail(tx, user.email);
    enforcePassword(password, user.email);
    const timestamp = now.toISOString();
    const passwordHash = await hashPassword(password);
    const accounts = await tx.update(schema.account).set({ password: passwordHash, updatedAt: timestamp })
      .where(and(eq(schema.account.userId, user.id), eq(schema.account.providerId, "credential"))).returning({ id: schema.account.id });
    if (accounts.length === 0) {
      await tx.insert(schema.account).values({ userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash });
    }
    await tx.delete(schema.session).where(eq(schema.session.userId, user.id));
    // This link and every other unused link of the user end with the password change.
    await endOpenResetLinks(tx, user.id, now);
  });
}
