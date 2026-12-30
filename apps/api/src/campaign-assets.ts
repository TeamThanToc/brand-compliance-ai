// Owner: Leader (Ownership.md), integration wiring. The campaigns module (M5) asks for two ports it does
// not own: M1 creates the asset row, M2 supplies each version's effective overall band. Until those slots
// ship their own adapters, this file gives the Worker both, so createAsset and the campaign overview work
// against the real database. Replace each function with the owning slot's adapter when it lands.
import { uuidv7 } from "@bcai/db";
import type { Asset, Band } from "@bcai/contracts";
import type { AppDeps } from "./env.js";
import type { SqlExecutor } from "./modules/roles/database.js";

const BAND_ORDER: Record<Band, number> = { fail: 0, review: 1, pass: 2, na: 3 };

/** M1's port: inserts the asset inside the caller's transaction (display id from asset_display_seq). */
async function createAsset(tx: SqlExecutor, input: { id?: string; campaignId: string; name: string; actorId: string }): Promise<Asset> {
  const { rows } = await tx.query<{
    id: string; displayId: string; campaignId: string; name: string;
    createdBy: string; versionCounter: number; createdAt: Date | string;
  }>(
    `INSERT INTO asset (id, campaign_id, name, created_by)
     VALUES ($1, $2, $3, $4)
     RETURNING id, display_id AS "displayId", campaign_id AS "campaignId", name,
               created_by AS "createdBy", version_counter AS "versionCounter", created_at AS "createdAt"`,
    [input.id ?? uuidv7(), input.campaignId, input.name, input.actorId],
  );
  const row = rows[0]!;
  return { ...row, createdAt: new Date(row.createdAt).toISOString() };
}

/**
 * M2's port: the worst band over the latest settled run of each check, where a later override
 * decision replaces that check's band. Versions that are still draft/scoring/failed or all-N/A
 * have no overall band (omitted from the map, AC-SCORE-07.1).
 */
async function overallBands(db: SqlExecutor, versionIds: string[]): Promise<ReadonlyMap<string, Band>> {
  if (versionIds.length === 0) return new Map();
  const { rows } = await db.query<{ versionId: string; status: string; band: Band | null }>(
    `SELECT r.version_id AS "versionId", r.status,
       CASE
         WHEN r.status = 'na' THEN 'na'
         WHEN r.status = 'succeeded' THEN COALESCE(o.to_band, cr.band)
         ELSE NULL
       END AS band
     FROM (
       SELECT DISTINCT ON (version_id, check_type) id, version_id, check_type, status
       FROM check_run WHERE version_id = ANY($1::uuid[])
       ORDER BY version_id, check_type, round DESC
     ) r
     LEFT JOIN check_result cr ON cr.run_id = r.id
     LEFT JOIN LATERAL (
       SELECT d.to_band FROM decision d
       WHERE d.version_id = r.version_id AND d.kind = 'override' AND d.check_type = r.check_type
         AND d.created_at >= cr.created_at
       ORDER BY d.created_at DESC, d.id DESC LIMIT 1
     ) o ON true`,
    [versionIds],
  );
  const grouped = new Map<string, { total: number; nonNa: Band[] }>();
  for (const row of rows) {
    const entry = grouped.get(row.versionId) ?? { total: 0, nonNa: [] };
    entry.total++;
    if ((row.status === "succeeded" || row.status === "na") && row.band) {
      if (row.band !== "na") entry.nonNa.push(row.band);
    } else {
      entry.total = -1; // unsettled or failed run: overall band is null
    }
    grouped.set(row.versionId, entry);
  }
  const bands = new Map<string, Band>();
  for (const [versionId, entry] of grouped) {
    if (entry.total !== 3 || entry.nonNa.length === 0) continue;
    entry.nonNa.sort((a, b) => BAND_ORDER[a] - BAND_ORDER[b]);
    bands.set(versionId, entry.nonNa[0]!);
  }
  return bands;
}

export const campaignAssets: NonNullable<AppDeps["campaignAssets"]> = { createAsset, overallBands };
