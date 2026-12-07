import { compareVersions } from "../../../../../packages/domain/src/assets/compare";
import { MOCK_MODE, api } from "../../data/client";
import { ApiRequestError, newRequestId } from "../../data/errors";

export async function loadComparison(versionId: string) {
  if (MOCK_MODE) return api.getVersionComparison(versionId);

  const current = await api.getVersionDetail(versionId);
  const { versions } = await api.getAssetWithVersions(current.campaign.id, current.asset.id);
  const previous = versions.find(({ version }) => version.versionNo === current.version.versionNo - 1);
  if (!previous) throw new ApiRequestError("NOT_FOUND", "This version has no predecessor.", newRequestId());
  return compareVersions(await api.getVersionDetail(previous.version.id), current);
}
