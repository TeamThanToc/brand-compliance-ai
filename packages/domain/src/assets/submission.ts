import type { Role, VersionStatus } from "@bcai/contracts";

export function editableDraftBlock(preparedBy: string, userId: string, roles: readonly Role[], status: VersionStatus) {
  if (preparedBy !== userId || !roles.includes("maker")) return "FORBIDDEN";
  return status === "draft" ? null : "INVALID_TRANSITION";
}

export function normalizeClaimValue(value: string) {
  return value.trim() || null;
}
