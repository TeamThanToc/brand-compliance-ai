// Owner: M4 (Ownership.md). The release slice of the data-access layer (UX-UI.md §6.6; FR-REL-01 … 07).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { mockClient } from "../../data/mock";

export type ReleaseApi = Pick<
  DataAccessClient,
  | "listReleaseCandidates"
  | "releaseVersion"
  | "getReleaseDetail"
>;

export const releaseApi: ReleaseApi = mockClient;
