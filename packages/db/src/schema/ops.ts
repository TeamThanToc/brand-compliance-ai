// Owner: Leader (Ownership.md). Feature flags for the OpenFeature provider (Data.md §3.6, DevOps-SRE.md §3).
import { sql } from "drizzle-orm";
import { boolean, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { at } from "./_shared.js";
import { user } from "./auth.js";

export const featureFlag = pgTable("feature_flag", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  rules: jsonb("rules").notNull().default(sql`'{}'::jsonb`),
  updatedBy: uuid("updated_by").references(() => user.id),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
