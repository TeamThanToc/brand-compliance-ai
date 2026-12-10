// Owner: Leader (Ownership.md). Feature flags `<module>.enabled` (Data.md §3.6, DevOps-SRE.md §3):
// in the prototype (mock data) every flag is on unless in VITE_FLAGS_OFF; against the real API
// flags come from the `feature_flag` table (GET /api/flags), with VITE_FLAGS_ON / VITE_FLAGS_OFF overrides.
const list = (v: string | undefined) =>
  new Set(
    (v ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  );

export const MOCK_FLAGS = import.meta.env.VITE_DATA_MODE !== "http";
const ON = list(import.meta.env.VITE_FLAGS_ON);
const OFF = list(import.meta.env.VITE_FLAGS_OFF);

export function resolveFlag(
  flag: string | undefined,
  opts: { mock?: boolean; on?: ReadonlySet<string>; off?: ReadonlySet<string>; serverFlags?: Readonly<Record<string, boolean>> } = {},
): boolean {
  if (!flag) return true;
  if ((opts.off ?? OFF).has(flag)) return false;
  if ((opts.mock ?? MOCK_FLAGS) || (opts.on ?? ON).has(flag)) return true;
  return Boolean(opts.serverFlags?.[flag]);
}

export function isEnabled(flag: string | undefined, serverFlags?: Readonly<Record<string, boolean>>): boolean {
  return resolveFlag(flag, { serverFlags });
}
