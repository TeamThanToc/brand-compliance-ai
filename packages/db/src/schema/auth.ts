// Owner: M6 (Ownership.md). Better Auth core tables plus our fields (Data.md §2).
// Configure Better Auth with advanced.database.generateId = uuidv7 so ids fit these uuid columns.
// If Better Auth's CLI generates a different shape, M6 updates this file in a contract-lane PR.
import { boolean, check, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { OrgRoleSchema } from "@bcai/contracts";
import { at, createdAt, id, oneOf, values } from "./_shared.js";

export const user = pgTable(
  "user",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    orgRole: text("org_role", { enum: values(OrgRoleSchema.options) }).notNull().default("member"),
    displayName: text("display_name").notNull(),
    createdAt: createdAt(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [check("user_org_role_ck", oneOf(t.orgRole, OrgRoleSchema.options))],
);

export const session = pgTable("session", {
  id: id(),
  expiresAt: at("expires_at").notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: uuid("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const account = pgTable("account", {
  id: id(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: uuid("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: at("access_token_expires_at"),
  refreshTokenExpiresAt: at("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: id(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: at("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
