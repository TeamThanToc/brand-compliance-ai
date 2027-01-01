// Owner: Leader (Ownership.md). The shape every API route is declared with.
// Module route files in ./routes/ use defineRoutes(); the OpenAPI document and the route
// registries are generated from them (ADR-057), so no one edits a shared list by hand.
import type { z } from "zod";
import type { ApiErrorCode, Role } from "./schemas/common.js";

export type Slot = "Leader" | "M1" | "M2" | "M3" | "M4" | "M5" | "M6";
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * Who may call a route. Campaign roles are checked in the campaign that owns the resource.
 * A non-member gets NOT_FOUND; a member without the role gets FORBIDDEN; an org admin can read
 * every campaign and use campaign-management actions (FR-ROLE-03, SRS.md §2.2).
 */
export type Access =
  | { kind: "public" }
  | { kind: "signed_in" }
  | { kind: "campaign_member" }
  | { kind: "campaign_role"; roles: readonly Role[] }
  | { kind: "org_admin" };

export type RequestBody =
  /** JSON body validated by the schema. With `optional`, no body at all counts as `{}`. */
  | { kind: "json"; schema: z.ZodType; optional?: true }
  /** Raw file bytes streamed to R2 with Content-Length; metadata in headers (spike S1, ADR-034). */
  | { kind: "binary"; maxBytes: number; contentTypes: readonly string[]; headers: z.ZodObject }
  /** multipart/form-data: one `file` part plus a `meta` part holding JSON. */
  | { kind: "multipart"; maxBytes: number; contentTypes: readonly string[]; fileRequired: boolean; meta: z.ZodObject };

export interface RouteDef {
  /** The DataAccessClient method that calls this route (UX-UI.md §6.6). */
  operationId: string;
  method: HttpMethod;
  /** Hono path syntax, e.g. /api/versions/:versionId. */
  path: `/api/${string}`;
  owner: Slot;
  fr: readonly string[];
  screens?: readonly string[];
  access: Access;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: RequestBody;
  /** The client sends an Idempotency-Key header; a repeat returns the first result (FR-REVIEW-08). */
  idempotent?: boolean;
  /** schema null with status 204 = no body; with contentType = a file stream. */
  success: { status: 200 | 201 | 204; schema: z.ZodType | null; contentType?: string };
  /** Route-specific errors. VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, RATE_LIMITED and INTERNAL apply to every route. */
  errors: readonly ApiErrorCode[];
  /** Served by Better Auth's own handler under /api/auth/*; listed for the client only. */
  provider?: "better-auth";
}

export const COMMON_ERRORS = ["VALIDATION_FAILED", "FORBIDDEN", "NOT_FOUND", "RATE_LIMITED", "INTERNAL"] as const;

export const defineRoutes = <const T extends readonly RouteDef[]>(routes: T): T => routes;

export const allow = {
  public: { kind: "public" },
  signedIn: { kind: "signed_in" },
  member: { kind: "campaign_member" },
  orgAdmin: { kind: "org_admin" },
  roles: (...roles: Role[]): Access => ({ kind: "campaign_role", roles }),
} as const satisfies Record<string, Access | ((...r: Role[]) => Access)>;
