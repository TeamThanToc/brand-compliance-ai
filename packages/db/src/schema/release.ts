// Owner: M4 (Ownership.md). Releases (Data.md §3.5). One release per version, ever; insert-only.
// Triggers owned by M4 (custom migrations): releaser ≠ preparer and ≠ approver; release gates
// expressible in SQL; locked after release (FR-REL-02, FR-REL-06).
import { sql } from "drizzle-orm";
import { jsonb, pgSequence, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { at, id } from "./_shared.js";
import { user } from "./auth.js";
import { assetVersion } from "./assets.js";
import { decision } from "./review.js";

export const releaseDisplaySeq = pgSequence("release_display_seq", { startWith: 1 });

export const release = pgTable("release", {
  id: id(),
  displayId: text("display_id")
    .notNull()
    .unique()
    .default(sql`('REL-' || lpad(nextval('release_display_seq')::text, 3, '0'))`),
  versionId: uuid("version_id")
    .notNull()
    .unique()
    .references(() => assetVersion.id),
  approvalId: uuid("approval_id")
    .notNull()
    .references(() => decision.id),
  packIds: uuid("pack_ids").array().notNull(),
  sha256: text("sha256").notNull(),
  releasedBy: uuid("released_by")
    .notNull()
    .references(() => user.id),
  releasedAt: at("released_at").notNull().defaultNow(),
  manifest: jsonb("manifest").notNull(),
  exportR2Key: text("export_r2_key"),
});
