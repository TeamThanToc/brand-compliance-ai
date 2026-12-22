// Owner: Leader (Ownership.md). An expired session (FR-AUTH-01: 7 days) makes the API answer FORBIDDEN,
// because SRS.md §1.5 has no "not signed in" code. When any request is refused that way, the session is
// read again: if it is gone, <RequireSession> sends the person to Sign in with the current page as `next`;
// if it is still there, the refusal was a real permission refusal and nothing else happens.
import type { QueryClient } from "@tanstack/react-query";
import { isApiError } from "../data/errors";

export const SESSION_QUERY_KEY = ["auth", "session"] as const;
const RECHECK_GAP_MS = 5_000;

export function sessionState(data: unknown, failed: boolean) {
  if (data != null) return "ready";
  return failed ? "retry" : "signed-out";
}

export function notificationInterval(status: string) {
  return status === "error" ? 120_000 : 15_000;
}

export function sessionRecheck(client: () => QueryClient, now: () => number = Date.now) {
  let last = -Infinity;
  return (error: unknown) => {
    if (!isApiError(error) || error.code !== "FORBIDDEN") return;
    const qc = client();
    // Nobody is signed in (a wrong password on Sign in): there is no session to lose.
    if (qc.getQueryData(SESSION_QUERY_KEY) == null) return;
    if (now() - last < RECHECK_GAP_MS) return;
    last = now();
    void qc.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
  };
}
