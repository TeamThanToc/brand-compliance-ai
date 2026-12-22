import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../data/errors";
import { SESSION_QUERY_KEY, sessionRecheck } from "./session-expiry";

function setup(signedIn: boolean) {
  const qc = new QueryClient();
  if (signedIn) qc.setQueryData(SESSION_QUERY_KEY, { user: { id: "usr_mai" } });
  const invalidate = vi.spyOn(qc, "invalidateQueries").mockResolvedValue();
  let clock = 0;
  const onError = sessionRecheck(() => qc, () => clock);
  return { invalidate, onError, tick: (ms: number) => (clock += ms) };
}

describe("FR-AUTH-01 an expired session leads to Sign in, not to an access error", () => {
  it("FR-AUTH-01 reads the session again when a signed-in request is refused with FORBIDDEN", () => {
    const { invalidate, onError } = setup(true);
    onError(new ApiRequestError("FORBIDDEN"));
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: SESSION_QUERY_KEY });
  });

  it("FR-AUTH-01 ignores other errors, refusals while signed out, and repeats within five seconds", () => {
    const signedOut = setup(false);
    signedOut.onError(new ApiRequestError("FORBIDDEN"));
    expect(signedOut.invalidate).not.toHaveBeenCalled();

    const s = setup(true);
    s.onError(new ApiRequestError("NOT_FOUND"));
    s.onError(new Error("network"));
    expect(s.invalidate).not.toHaveBeenCalled();
    s.onError(new ApiRequestError("FORBIDDEN"));
    s.onError(new ApiRequestError("FORBIDDEN"));
    expect(s.invalidate).toHaveBeenCalledTimes(1);
    s.tick(5_000);
    s.onError(new ApiRequestError("FORBIDDEN"));
    expect(s.invalidate).toHaveBeenCalledTimes(2);
  });
});
import { sessionState, notificationInterval } from "./session-expiry";

it("FR-AUTH-01 distinguishes a server failure from a confirmed logout", () => {
  expect(sessionState(undefined, true)).toBe("retry");
  expect(sessionState(null, false)).toBe("signed-out");
  expect(sessionState(null, true)).toBe("retry");
  expect(sessionState({}, false)).toBe("ready");
  expect(sessionState({}, true)).toBe("ready");
});

it("FR-NOTIF-01 slows polling during outages and recovers after success", () => {
  expect(notificationInterval("error")).toBe(120_000);
  expect(notificationInterval("success")).toBe(15_000);
});
