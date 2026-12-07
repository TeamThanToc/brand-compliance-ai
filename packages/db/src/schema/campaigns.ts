// Owner: M5 (Ownership.md). Campaigns, members and roles, allowed marks, pack mapping (Data.md §3.1, §3.2).
import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { CampaignStatusSchema, ChannelSchema, RoleSchema } from "@bcai/contracts";
import { allOf, at, createdAt, id, oneOf, values } from "./_shared.js";
import { user } from "./auth.js";
import { rulePack } from "./rules.js";

export const campaign = pgTable(
  "campaign",
  {
    id: id(),
    name: text("name").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id),
    market: text("market").notNull().default("SG"),
    reviewDeadline: at("review_deadline"),
    endsAt: at("ends_at").notNull(),
    status: text("status", { enum: values(CampaignStatusSchema.options) }).notNull().default("active"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [check("campaign_status_ck", oneOf(t.status, CampaignStatusSchema.options))],
);

/** One row per (campaign, user, role): a person may hold several roles (NF-OP-02, FR-ROLE-01). */
export const campaignMember = pgTable(
  "campaign_member",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaign.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    role: text("role", { enum: values(RoleSchema.options) }).notNull(),
    grantedBy: uuid("granted_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.userId, t.role] }),
    check("campaign_member_role_ck", oneOf(t.role, RoleSchema.options)),
    index("campaign_member_user_idx").on(t.userId),
  ],
);

export const allowedMark = pgTable(
  "allowed_mark",
  {
    id: id(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaign.id),
    label: text("label").notNull(),
    ownerName: text("owner_name").notNull(),
    r2Key: text("r2_key").notNull(),
    sha256: text("sha256").notNull(),
    originalName: text("original_name").notNull(),
    mime: text("mime").notNull(),
    channels: text("channels").array().notNull(),
    validFrom: at("valid_from").notNull(),
    validUntil: at("valid_until").notNull(),
    permissionRef: text("permission_ref").notNull(),
    addedBy: uuid("added_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("allowed_mark_channels_ck", allOf(t.channels, ChannelSchema.options)),
    check("allowed_mark_mime_ck", sql`${t.mime} in ('image/png', 'image/jpeg')`),
    check("allowed_mark_validity_ck", sql`${t.validUntil} > ${t.validFrom}`),
    index("allowed_mark_campaign_idx").on(t.campaignId),
  ],
);

export const campaignPack = pgTable(
  "campaign_pack",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaign.id),
    channel: text("channel", { enum: values(ChannelSchema.options) }).notNull(),
    packId: uuid("pack_id")
      .notNull()
      .references(() => rulePack.id),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.channel] }), check("campaign_pack_channel_ck", oneOf(t.channel, ChannelSchema.options))],
);
