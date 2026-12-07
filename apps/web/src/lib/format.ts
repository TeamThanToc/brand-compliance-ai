// Owner: Leader (Ownership.md). Formatting helpers: Singapore time (SGT, UTC+8), sizes, hashes.
const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

function sgtParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + SGT_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
    time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`,
    seconds: p(d.getUTCSeconds()),
  };
}

/** 2026-12-06 16:45:00 SGT */
export function sgtDateTime(iso: string | null | undefined, withSeconds = true): string {
  if (!iso) return "—";
  const s = sgtParts(iso);
  return `${s.date} ${s.time}${withSeconds ? `:${s.seconds}` : ""} SGT`;
}

/** 2026-12-06 SGT */
export function sgtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return `${sgtParts(iso).date} SGT`;
}

/** 2026-12-06T08:45:00Z */
export function utcStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Relative age: 4h, 2d, 35m. */
export function age(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function shortHash(sha: string | null | undefined): string {
  if (!sha) return "—";
  return `${sha.slice(0, 6)}…${sha.slice(-4)}`;
}

export function percent(n: number): string {
  return `${n.toFixed(1)}%`;
}

/** A value for <input type="date"> from an ISO time, in SGT. */
export function toDateInput(iso: string | null | undefined): string {
  return iso ? sgtParts(iso).date : "";
}

/** End of a Singapore calendar day as UTC ISO (23:59:59 SGT). */
export function endOfSgtDay(date: string): string {
  return new Date(`${date}T23:59:59+08:00`).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function startOfSgtDay(date: string): string {
  return new Date(`${date}T00:00:00+08:00`).toISOString().replace(/\.\d{3}Z$/, "Z");
}
