import type { Role, VersionStatus } from "@bcai/contracts";

export function discardBlock(preparedBy: string, caller: string, roles: readonly Role[], status: VersionStatus) {
  if (caller !== preparedBy && !roles.includes("admin")) return "FORBIDDEN";
  if (status !== "draft") return "INVALID_TRANSITION";
  return null;
}
