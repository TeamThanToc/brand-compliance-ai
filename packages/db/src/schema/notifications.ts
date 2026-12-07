// Owner: M5 (Ownership.md). Notifications (Data.md §3.5, FR-NOTIF). Only read_at and email_status change.
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { EmailStatusSchema, NotificationKindSchema } from "@bcai/contracts";
import { at, createdAt, id, oneOf, values } from "./_shared.js";
import { user } from "./auth.js";

export const notification = pgTable(
  "notification",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    kind: text("kind", { enum: values(NotificationKindSchema.options) }).notNull(),
    payload: jsonb("payload").notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
    readAt: at("read_at"),
    emailStatus: text("email_status", { enum: values(EmailStatusSchema.options) }).notNull().default("none"),
  },
  (t) => [
    check("notification_kind_ck", oneOf(t.kind, NotificationKindSchema.options)),
    check("notification_email_status_ck", oneOf(t.emailStatus, EmailStatusSchema.options)),
    index("notification_user_created_idx").on(t.userId, t.createdAt.desc()),
  ],
);
