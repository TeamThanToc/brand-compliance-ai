// Owner: M1 (Ownership.md). Assets, versions, claims (Data.md §3.3).
// Triggers owned by M1 (custom migrations): allowed transitions (Architecture.md §5);
// submission fields and claims frozen after submit. The one-in-flight rule is the partial index below.
import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, pgSequence, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { ChannelSchema, IntentSchema, VersionStatusSchema } from "@bcai/contracts";
import { at, createdAt, id, oneOf, values } from "./_shared.js";
import { user } from "./auth.js";
import { campaign } from "./campaigns.js";

export const assetDisplaySeq = pgSequence("asset_display_seq", { startWith: 101 });
export const claimDisplaySeq = pgSequence("claim_display_seq", { startWith: 1 });

export const asset = pgTable(
  "asset",
  {
    id: id(),
    displayId: text("display_id")
      .notNull()
      .unique()
      .default(sql`('AS-' || nextval('asset_display_seq'))`),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaign.id),
    name: text("name").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    /** Allocates version n+1 under a row lock (Data.md §3.3). */
    versionCounter: integer("version_counter").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("asset_campaign_idx").on(t.campaignId)],
);

export const assetVersion = pgTable(
  "asset_version",
  {
    id: id(),
    assetId: uuid("asset_id")
      .notNull()
      .references(() => asset.id),
    versionNo: integer("version_no").notNull(),
    status: text("status", { enum: values(VersionStatusSchema.options) }).notNull().default("draft"),
    r2Key: text("r2_key").notNull(),
    sha256: text("sha256").notNull(),
    originalName: text("original_name").notNull(),
    mime: text("mime").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    /** As reported by the browser; advisory (ADR-054). */
    pageCount: integer("page_count").notNull(),
    preparedBy: uuid("prepared_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    channel: text("channel", { enum: values(ChannelSchema.options) }),
    intent: text("intent", { enum: values(IntentSchema.options) }),
    market: text("market").notNull().default("SG"),
    caption: text("caption"),
    landingUrl: text("landing_url"),
    submittedAt: at("submitted_at"),
    escalated: boolean("escalated").notNull().default(false),
    statusChangedAt: at("status_changed_at").notNull().defaultNow(),
  },
  (t) => [
    unique("asset_version_no_uq").on(t.assetId, t.versionNo),
    /** One version in flight per asset (ADR-027, ADR-043). */
    uniqueIndex("asset_version_in_flight_uq")
      .on(t.assetId)
      .where(sql`${t.status} in ('draft', 'scoring', 'in_review')`),
    check("asset_version_status_ck", oneOf(t.status, VersionStatusSchema.options)),
    check("asset_version_channel_ck", sql`${t.channel} is null or ${oneOf(t.channel, ChannelSchema.options)}`),
    check("asset_version_intent_ck", sql`${t.intent} is null or ${oneOf(t.intent, IntentSchema.options)}`),
    check("asset_version_mime_ck", sql`${t.mime} in ('image/png', 'image/jpeg', 'application/pdf')`),
    check("asset_version_size_ck", sql`${t.sizeBytes} > 0 and ${t.sizeBytes} <= 20971520`),
    check("asset_version_landing_ck", sql`${t.landingUrl} is null or ${t.landingUrl} like 'https://%'`),
    index("asset_version_asset_no_idx").on(t.assetId, t.versionNo.desc()),
    index("asset_version_status_changed_idx").on(t.status, t.statusChangedAt),
    index("asset_version_prepared_by_idx").on(t.preparedBy),
  ],
);

export const claim = pgTable(
  "claim",
  {
    id: id(),
    displayId: text("display_id")
      .notNull()
      .unique()
      .default(sql`('CLM-' || lpad(nextval('claim_display_seq')::text, 3, '0'))`),
    versionId: uuid("version_id")
      .notNull()
      .references(() => assetVersion.id),
    text: text("text").notNull(),
    sourceRef: text("source_ref").notNull(),
    sourceR2Key: text("source_r2_key"),
    sourceFileName: text("source_file_name"),
    limits: text("limits"),
    validUntil: at("valid_until"),
    location: text("location"),
    createdAt: createdAt(),
  },
  (t) => [index("claim_version_idx").on(t.versionId)],
);
