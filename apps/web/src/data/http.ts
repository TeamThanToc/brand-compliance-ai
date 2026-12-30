// Owner: Leader (Ownership.md). The fetch helper module slices use when they switch from the prototype's
// fake server to the real API: same-origin cookie session, JSON in and out, and the one error shape of
// FR-OPS-02 turned into ApiRequestError so pages handle both modes the same way.
import { ApiErrorCodeSchema } from "@bcai/contracts";
import { ApiRequestError, newRequestId } from "./errors";

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined | null>;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/** Shown when a write may or may not have reached the database. It must never say that nothing was saved. */
export const UNKNOWN_OUTCOME_MESSAGE = "We could not confirm whether your change was saved. Check the record before you try again.";

const unknownOutcomes = new WeakSet<object>();

/** True for a write whose result is unknown: the caller reads the record again instead of assuming it failed. */
export function isUnknownOutcome(error: unknown): boolean {
  return typeof error === "object" && error !== null && unknownOutcomes.has(error);
}

function unknownOutcome(requestId: string): ApiRequestError {
  const error = new ApiRequestError("INTERNAL", UNKNOWN_OUTCOME_MESSAGE, requestId);
  unknownOutcomes.add(error);
  return error;
}

// A Worker that runs out of CPU fails a request now and then (Workers Free). Reading again is safe; writing is not.
const READ_RETRY_DELAYS_MS = [1_000, 3_000];

async function sendRead(send: () => Promise<Response>, signal?: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const delay = signal?.aborted ? undefined : READ_RETRY_DELAYS_MS[attempt];
    try {
      const res = await send();
      if (res.status < 500 || delay === undefined) return res;
    } catch (error) {
      if (delay === undefined) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

export async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
  let body = opts.body;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  }
  // Signing in writes no record the person could look for.
  const writes = !["GET", "HEAD"].includes(method.toUpperCase()) && !url.pathname.startsWith("/api/auth/sign-");
  let res: Response;
  try {
    const send = () => fetch(url, { method, headers, body, credentials: "same-origin", signal: opts.signal });
    res = ["GET", "HEAD"].includes(method.toUpperCase()) ? await sendRead(send, opts.signal) : await send();
  } catch {
    if (writes) throw unknownOutcome(newRequestId());
    throw new ApiRequestError("INTERNAL", "Network problem. Check your connection and try again.", newRequestId());
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const e = (data ?? {}) as { code?: unknown; message?: unknown; requestId?: unknown; details?: unknown };
    const code = ApiErrorCodeSchema.safeParse(e.code);
    // A 5xx, or an answer that is not ours (a platform error page), can follow a committed write.
    if (writes && res.status >= 500 && (!code.success || code.data === "INTERNAL")) {
      throw unknownOutcome(typeof e.requestId === "string" ? e.requestId : (res.headers.get("x-request-id") ?? newRequestId()));
    }
    throw new ApiRequestError(
      code.success ? code.data : "INTERNAL",
      typeof e.message === "string" ? e.message : undefined,
      typeof e.requestId === "string" ? e.requestId : (res.headers.get("x-request-id") ?? newRequestId()),
      e.details,
    );
  }
  if (writes && data === null) throw unknownOutcome(res.headers.get("x-request-id") ?? newRequestId());
  return data as T;
}
