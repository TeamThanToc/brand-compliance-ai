// Owner: Leader (Ownership.md). The signed-in person for every screen (FR-AUTH-01): one query
// ["auth", "session"], a guard for signed-in routes, and a hook for permission checks.
import type { SessionUser } from "@bcai/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { api } from "../data/client";
import { can as canDo, type Action } from "../lib/permissions";
import { SESSION_QUERY_KEY, sessionState } from "./session-expiry";

export const SESSION_KEY = SESSION_QUERY_KEY;

export function useSessionQuery() {
  return useQuery({ queryKey: SESSION_KEY, queryFn: () => api.getSession(), staleTime: 60_000 });
}

const SessionContext = createContext<SessionUser | null>(null);

/** The signed-in person; only valid inside <RequireSession>. */
export function useMe(): SessionUser {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useMe outside RequireSession");
  return s;
}

export function useCan() {
  const me = useMe();
  return (action: Action, campaignId?: string) => canDo(me, action, campaignId);
}

export function RequireSession({ children }: { children: ReactNode }) {
  const { data, isPending, isError, isFetching, refetch } = useSessionQuery();
  const location = useLocation();
  if (isPending)
    return (
      <div className="flex min-h-screen items-center justify-center text-muted" aria-busy="true">
        Loading your workspace…
      </div>
    );
  if (sessionState(data, isError) === "retry")
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p role="alert">We could not check your session. Try again to reopen this page.</p>
        <button type="button" className="underline" disabled={isFetching} onClick={() => void refetch()}>
          {isFetching ? "Checking..." : "Try again"}
        </button>
      </main>
    );
  if (!data) return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <SessionContext.Provider value={data}>{children}</SessionContext.Provider>;
}

/** After sign-in, sign-out or a persona switch: drop every cached answer of the previous person. */
export function useResetSession() {
  const qc = useQueryClient();
  return (next: SessionUser | null) => {
    qc.clear();
    qc.setQueryData(SESSION_KEY, next);
  };
}
