// Owner: Leader (Ownership.md). Binds a contract route (packages/contracts) to a handler:
// access check, flag check and Zod validation at the edge (Architecture.md §10), one place for every slot.
import type { Context } from "hono";
import type { z } from "zod";
import type { RouteDef } from "@bcai/contracts";
import type { AppEnv, ModuleApp, Session } from "./env.js";
import { ApiFailure } from "./errors.js";

type Infer<S> = S extends z.ZodType ? z.infer<S> : undefined;
type BodyOf<R extends RouteDef> = R["body"] extends { kind: "json"; schema: infer S } ? Infer<S> : undefined;

export interface RouteInput<R extends RouteDef> {
  params: Infer<R["params"]>;
  query: Infer<R["query"]>;
  /** Parsed JSON for json bodies. Binary and multipart bodies are read from c.req by the handler (ADR-034). */
  body: BodyOf<R>;
  /** Null only on public routes. */
  session: Session | null;
}

export type Handler<R extends RouteDef> = (c: Context<AppEnv>, input: RouteInput<R>) => Response | Promise<Response>;

export interface BindOptions {
  /** Feature flag that must be on, e.g. "assets.enabled". When off, the route answers NOT_FOUND. */
  flag?: string;
}

function checkAccess(def: RouteDef, session: Session | null) {
  if (def.access.kind === "public") return;
  // No error code exists for "not signed in"; FORBIDDEN is the closest one in SRS.md §1.5.
  if (!session) throw new ApiFailure("FORBIDDEN");
  if (def.access.kind === "org_admin" && session.orgRole !== "org_admin") throw new ApiFailure("FORBIDDEN");
  // campaign_member and campaign_role: the handler checks the campaign that owns the resource with
  // M5's permission matrix (FR-ROLE-03), because only it knows that campaign.
}

function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiFailure("VALIDATION_FAILED");
  return result.data;
}

/** Registers `def` on `app`. Routes served by Better Auth are not bound here. */
export function bindRoute<const R extends RouteDef>(app: ModuleApp, def: R, handler: Handler<R>, options: BindOptions = {}) {
  if (def.provider === "better-auth") throw new Error(`${def.operationId} is served by Better Auth, not bindRoute()`);
  const method = def.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete";

  app[method](def.path, async (c) => {
    const deps = c.get("deps");
    if (options.flag && !(await deps.flags.isEnabled(options.flag, c.env))) throw new ApiFailure("NOT_FOUND");

    const session = c.get("session");
    checkAccess(def, session);

    const params = def.params ? parse(def.params, c.req.param()) : undefined;
    const query = def.query ? parse(def.query, c.req.query()) : undefined;
    let body: unknown;
    if (def.body?.kind === "json") {
      let raw: unknown;
      try {
        const text = await c.req.text();
        raw = text === "" && def.body.optional ? {} : JSON.parse(text);
      } catch {
        throw new ApiFailure("VALIDATION_FAILED");
      }
      body = parse(def.body.schema, raw);
    }
    return handler(c, { params, query, body, session } as RouteInput<R>);
  });
}
