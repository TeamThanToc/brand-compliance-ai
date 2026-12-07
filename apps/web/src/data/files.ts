// Owner: Leader (Ownership.md). Short-lived links to a version's file (FR-ASSET-06: signed URLs valid for
// 5 minutes). The key is not under a module name on purpose: invalidating "assets" after a change must
// not reload the artwork in every open viewer.
import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

export function useVersionFile(versionId: string | null | undefined) {
  return useQuery({
    queryKey: ["files", versionId],
    queryFn: () => api.getVersionFileUrl(versionId!, "inline"),
    enabled: Boolean(versionId),
    staleTime: 4 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
}

/** Asks for an attachment link (recorded as FILE_DOWNLOADED) and starts the download. */
export async function downloadVersionFile(versionId: string, fileName: string): Promise<void> {
  const { url } = await api.getVersionFileUrl(versionId, "attachment");
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
