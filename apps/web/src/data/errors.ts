// Owner: Leader (Ownership.md). The client-side form of the API error shape (SRS.md §1.5, contracts ApiErrorSchema).
import type { ApiError, ApiErrorCode } from "@bcai/contracts";
import { API_ERROR_MESSAGES } from "../lib/copy";

export class ApiRequestError extends Error implements ApiError {
  readonly code: ApiErrorCode;
  readonly requestId: string;
  /** Extra data some errors carry, for example the failing gates of GATE_BLOCKED. */
  readonly details: unknown;

  constructor(code: ApiErrorCode, message?: string, requestId?: string, details?: unknown) {
    super(message ?? API_ERROR_MESSAGES[code]);
    this.name = "ApiRequestError";
    this.code = code;
    this.requestId = requestId ?? newRequestId();
    this.details = details;
  }
}

export function isApiError(e: unknown): e is ApiRequestError {
  return e instanceof ApiRequestError;
}

/** Any thrown value as an API error the UI can show (unknown errors become INTERNAL). */
export function toApiError(e: unknown): ApiRequestError {
  if (isApiError(e)) return e;
  return new ApiRequestError("INTERNAL");
}

export function newRequestId(): string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  let s = "req_";
  for (let i = 0; i < 12; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}
