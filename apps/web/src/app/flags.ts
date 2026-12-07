// Owner: Leader (Ownership.md). Feature flags `<module>.enabled`: every feature without a backend stays
// behind a flag (process doc, execution step 1). In the prototype (mock data) every flag is on; against
// the real API a flag is on only when listed in VITE_FLAGS_ON. VITE_FLAGS_OFF turns flags off in both.
const list = (v: string | undefined) =>
  new Set(
    (v ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  );

const MOCK = import.meta.env.VITE_DATA_MODE !== "http";
const ON = list(import.meta.env.VITE_FLAGS_ON);
const OFF = list(import.meta.env.VITE_FLAGS_OFF);

export function isEnabled(flag: string | undefined): boolean {
  if (!flag) return true;
  if (OFF.has(flag)) return false;
  return MOCK || ON.has(flag);
}
