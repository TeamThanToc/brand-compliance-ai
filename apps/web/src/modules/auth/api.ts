// Owner: M6 (Ownership.md). The auth slice of the data-access layer (UX-UI.md §6.6; FR-AUTH-01 … 04).
// Prototype: served by the in-browser fake server. When this module's vertical slice lands, replace
// `mockClient` below with calls to the real routes (see src/data/http.ts); pages do not change.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { mockClient } from "../../data/mock";

export type AuthApi = Pick<
  DataAccessClient,
  | "getSession"
  | "signIn"
  | "signOut"
  | "getInvitation"
  | "acceptInvitation"
  | "validateResetToken"
  | "resetPassword"
>;

export const authApi: AuthApi = mockClient;
