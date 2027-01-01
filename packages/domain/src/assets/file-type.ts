// Owner: M1 (Ownership.md). The name of an upload against the type read from its first bytes (FR-ASSET-01).
// The browser asks before it sends the file and the API asks again, so both give the same answer.
export type AssetMime = "image/png" | "image/jpeg" | "application/pdf";

const MIME_BY_EXTENSION: ReadonlyMap<string, AssetMime> = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["pdf", "application/pdf"],
]);

/** False when the extension names another type than the contents. A name without a known extension says nothing. */
export function nameMatchesType(fileName: string, mime: AssetMime): boolean {
  const named = MIME_BY_EXTENSION.get(/\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? "");
  return named === undefined || named === mime;
}
