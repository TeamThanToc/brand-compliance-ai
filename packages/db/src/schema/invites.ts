// Owner: M6 (Ownership.md). Invitations and password resets (Data.md §3.1, FR-AUTH-02, FR-AUTH-04).
import { check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { RoleSchema } from "@bcai/contracts";
import { allOf, at, createdAt, id, oneOf, values } from "./_shared.js";
import { user } from "./auth.js";
import { campaign } from "./campaigns.js";

/** Email delivery of the link; a failed email leaves the link valid (FR-AUTH-02, ADR-042). */
export const LINK_EMAIL_STATUS = values(["pending", "sent", "failed"] as const);

export const invitation = pgTable(
  "invitation",
  {
    id: id(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaign.id),
    email: text("email").notNull(),
    roles: text("roles").array().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: at("expires_at").notNull(),
    acceptedAt: at("accepted_at"),
    revokedAt: at("revoked_at"),
    emailStatus: text("email_status", { enum: LINK_EMAIL_STATUS }).notNull().default("pending"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("invitation_roles_ck", allOf(t.roles, RoleSchema.options)),
    check("invitation_email_status_ck", oneOf(t.emailStatus, LINK_EMAIL_STATUS)),
    index("invitation_campaign_idx").on(t.campaignId),
  ],
);

export const passwordReset = pgTable(
  "password_reset",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: at("expires_at").notNull(),
    usedAt: at("used_at"),
    emailStatus: text("email_status", { enum: LINK_EMAIL_STATUS }).notNull().default("pending"),
    issuedBy: uuid("issued_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [check("password_reset_email_status_ck", oneOf(t.emailStatus, LINK_EMAIL_STATUS)), index("password_reset_user_idx").on(t.userId)],
);
