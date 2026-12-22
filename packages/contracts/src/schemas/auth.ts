// Owner: M6 (Ownership.md). Users, session, invitations, password resets (FR-AUTH, Data.md §3.1).
// Moved from fixtures/schemas at Stage 5; this package is the API contract.
import { z } from "zod";
import { EmailStatusSchema, IsoUtcSchema, OrgRoleSchema, RoleSchema } from "./common.js";

export const UserSchema = z.object({
  id: z.string(),
  displayName: z.string().min(1),
  email: z.string().email(),
  orgRole: OrgRoleSchema,
  createdAt: IsoUtcSchema,
});
export type User = z.infer<typeof UserSchema>;

export const SessionUserSchema = z.object({
  user: UserSchema,
  campaignRoles: z.record(z.string(), z.array(RoleSchema)),
});
export type SessionUser = z.infer<typeof SessionUserSchema>;

export const InvitationSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  campaignName: z.string(),
  email: z.string().email(),
  roles: z.array(RoleSchema).min(1),
  tokenPreview: z.string(),
  expiresAt: IsoUtcSchema,
  acceptedAt: IsoUtcSchema.nullable(),
  revokedAt: IsoUtcSchema.nullable(),
  emailStatus: EmailStatusSchema,
  createdBy: z.string(),
  createdAt: IsoUtcSchema,
});
export type Invitation = z.infer<typeof InvitationSchema>;

/** What the invitee's page reads: `accountExists` tells it to ask for sign-in instead of a new password (FR-AUTH-03). */
export const InvitationReadSchema = InvitationSchema.extend({ accountExists: z.boolean() });
export type InvitationRead = z.infer<typeof InvitationReadSchema>;

export const PasswordResetTokenSchema = z.object({
  id: z.string(),
  userId: z.string(),
  emailMasked: z.string(),
  tokenPreview: z.string(),
  expiresAt: IsoUtcSchema,
  usedAt: IsoUtcSchema.nullable(),
  issuedBy: z.string(),
  emailStatus: EmailStatusSchema,
  createdAt: IsoUtcSchema,
});
export type PasswordResetToken = z.infer<typeof PasswordResetTokenSchema>;
