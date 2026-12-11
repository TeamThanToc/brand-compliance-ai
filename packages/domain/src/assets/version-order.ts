import type { AssetVersion } from "@bcai/contracts";

/** Keep discarded versions visible while excluding them from the current version. */
export function summarizeVersionOrder<T extends Pick<AssetVersion, "status" | "versionNo">>(versions: readonly T[]) {
  const newestFirst = versions.toSorted((left, right) => right.versionNo - left.versionNo);
  const latest = newestFirst.find((version) => version.status !== "discarded");
  return newestFirst.map((version) => ({
    version,
    isLatest: version === latest,
    isSuperseded: version.status === "approved" && version !== latest,
  }));
}
