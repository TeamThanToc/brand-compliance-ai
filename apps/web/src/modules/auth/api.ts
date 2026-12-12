// Owner: M6 (Ownership.md). Auth HTTP and demo entry points.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { ApiRequestError, newRequestId } from "../../data/errors";
import { request } from "../../data/http";
import { mockClient } from "../../data/mock";

export type AuthApi = Pick<
  DataAccessClient,
  "getSession" | "signIn" | "signOut" | "getInvitation" | "acceptInvitation" | "validateResetToken" | "resetPassword"
>;

const invitationPath = (token: string) => "/api/invitations/" + encodeURIComponent(token);
const resetPath = (token: string) => "/api/password-resets/" + encodeURIComponent(token);
const getSession: AuthApi["getSession"] = () => request("GET", "/api/me");

export const authApi: AuthApi = import.meta.env.VITE_DATA_MODE === "http" ? {
  getSession,
  signIn: async (input) => {
    await request("POST", "/api/auth/sign-in/email", { json: input });
    const session = await getSession();
    if (!session) throw new ApiRequestError("FORBIDDEN", "Your session could not be established.", newRequestId());
    return session;
  },
  signOut: async () => {
    await request("POST", "/api/auth/sign-out", { json: {} });
  },
  getInvitation: (token) => request("GET", invitationPath(token)),
  acceptInvitation: ({ token, ...input }) => request("POST", invitationPath(token) + "/accept", { json: input }),
  validateResetToken: (token) => request("GET", resetPath(token)),
  resetPassword: ({ token, password }) => request("POST", resetPath(token) + "/confirm", { json: { password } }),
} : mockClient;
