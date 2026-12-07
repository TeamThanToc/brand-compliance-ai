// Owner: Leader (Ownership.md). The one error shape {code, message, requestId} (FR-OPS-02, SRS.md §1.5).
import type { Context } from "hono";
import { API_ERROR_STATUS, type ApiError, type ApiErrorCode } from "@bcai/contracts";
import type { AppEnv } from "./env.js";

/** Safe default messages. Route code may pass its own; it must never contain SQL, stack traces or provider text. */
const DEFAULT_MESSAGE: Record<ApiErrorCode, string> = {
  VALIDATION_FAILED: "The request is not valid.",
  FILE_TYPE: "This file type is not accepted.",
  FILE_TOO_LARGE: "The file is too large.",
  TOO_MANY_PAGES: "The file has too many pages.",
  HASH_MISMATCH: "The file does not match its hash.",
  VERSION_IN_FLIGHT: "Another version of this asset is already in progress.",
  CAMPAIGN_INACTIVE: "The campaign is not active.",
  NO_PACK_FOR_CHANNEL: "No rule pack is mapped to this channel.",
  INVALID_TRANSITION: "This action is not allowed in the current state.",
  STALE_VERSION: "The version changed; reload and try again.",
  NOT_OVERRIDABLE: "This check cannot be overridden.",
  GATE_BLOCKED: "A release gate is not met.",
  SEPARATION_OF_DUTIES: "You cannot act on your own work.",
  FORBIDDEN: "You do not have access to this action.",
  NOT_FOUND: "Not found.",
  RATE_LIMITED: "Too many requests; try again shortly.",
  INTERNAL: "Something went wrong. Quote the request id if you report it.",
};

/** Throw this from route code to answer with a known error code. */
export class ApiFailure extends Error {
  readonly code: ApiErrorCode;
  constructor(code: ApiErrorCode, message?: string) {
    super(message ?? DEFAULT_MESSAGE[code]);
    this.name = "ApiFailure";
    this.code = code;
  }
}

export const fail = (code: ApiErrorCode, message?: string): never => {
  throw new ApiFailure(code, message);
};

export function errorBody(code: ApiErrorCode, requestId: string, message?: string): ApiError {
  return { code, message: message ?? DEFAULT_MESSAGE[code], requestId };
}

/** Answers with the error shape and the status of the code. */
export function apiError(c: Context<AppEnv>, code: ApiErrorCode, message?: string) {
  return c.json(errorBody(code, c.get("requestId"), message), API_ERROR_STATUS[code]);
}
