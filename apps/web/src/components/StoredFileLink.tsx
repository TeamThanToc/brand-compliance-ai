// Owner: Leader (Ownership.md). A download link to a stored file: override evidence and claim sources
// (FR-REVIEW-04, FR-ASSET-03, ADR-067). The prototype has no file store, so there it shows the name only.
import { Download } from "lucide-react";
import { MOCK_MODE } from "../data/client";

export const evidencePath = (decisionId: string) => `/api/decisions/${encodeURIComponent(decisionId)}/evidence`;
export const claimSourcePath = (versionId: string, claimId: string) =>
  `/api/versions/${encodeURIComponent(versionId)}/claims/${encodeURIComponent(claimId)}/source`;

export function StoredFileLink({ href, name }: { href: string; name: string }) {
  if (MOCK_MODE) return <span>{name}</span>;
  return (
    <a href={href} download={name} className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-ink">
      <Download className="size-3" aria-hidden />
      {name}
    </a>
  );
}
