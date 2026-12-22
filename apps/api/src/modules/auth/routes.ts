import { requestDb } from "../../request-db.js";
import { accessOrigin, createAccessMailer } from "./access-mail.js";
import { limitSignIn, type AuthTransaction } from "./rate-limit.js";
import { adminRoutes, authRoutes } from "@bcai/contracts";
import { type Db } from "@bcai/db";
import { Hono } from "hono";
import { bindRoute } from "../../bind.js";
import type { AppDeps, AppEnv, Bindings, Session } from "../../env.js";
import { ApiFailure } from "../../errors.js";
import { acceptInvitation, applyPasswordReset, createInvitation, issueResetLink, listAdminUsers, readInvitation, readSessionUser, validateResetLink } from "./accounts.js";

interface BetterAuthProvider {
  handle(request: Request, env: Bindings, tx?: AuthTransaction): Promise<Response>;
  hashPassword(password: string): Promise<string>;
}

function requireAuthProvider(deps: AppDeps & { authProvider?: BetterAuthProvider }, supplied?: BetterAuthProvider) {
  const provider = supplied ?? deps.authProvider;
  if (!provider) throw new ApiFailure("INTERNAL");
  return provider;
}

async function withDb<T>(env: Bindings, run: (db: Db) => Promise<T>) {
  if (!env?.DATABASE_URL) throw new ApiFailure("INTERNAL");
  const { db, close } = requestDb(env);
  try {
    return await run(db);
  } finally {
    await close();
  }
}

function signedIn(session: Session | null) {
  if (!session) throw new ApiFailure("FORBIDDEN");
  return session;
}

const [signIn, signOut, me, invite, read, accept, validate, reset, issue] = authRoutes;
const [listUsers] = adminRoutes;
const flag = { flag: "auth.enabled" };

export function createAuthRoutes(provider?: BetterAuthProvider) {
  const app = new Hono<AppEnv>();

  for (const path of [read.path, accept.path, validate.path, reset.path]) {
    app.use(path, async (c, next) => {
      const logger = c.get("log");
      c.set("log", {
        info: (event, fields) => logger.info(event, event === "request" ? { ...fields, path } : fields),
        error: logger.error,
      });
      c.header("Cache-Control", "private, no-store");
      c.header("Referrer-Policy", "no-referrer");
      await next();
    });
  }

  for (const route of [signIn, signOut]) {
    app.post(route.path, async (c) => {
      const deps = c.get("deps");
      if (!(await deps.flags.isEnabled("auth.enabled", c.env))) throw new ApiFailure("NOT_FOUND");
      if (route === signOut) {
        signedIn(c.get("session"));
        const auth = requireAuthProvider(deps, provider);
        const response = await auth.handle(c.req.raw, c.env);
        if (!response.ok) throw new ApiFailure("INTERNAL");
        return response;
      }

      const request = c.req.raw;
      const raw = await request.clone().json().catch(() => null);
      const parsed = signIn.body.schema.safeParse(raw);
      if (!parsed.success) throw new ApiFailure("VALIDATION_FAILED");
      const auth = requireAuthProvider(deps, provider);
      const response = await withDb(c.env, (db) => limitSignIn(db, parsed.data.email, deps.now(), (tx) => auth.handle(request, c.env, tx)));
      if (response.ok) return response;
      void response.body?.cancel().catch(() => undefined);
      if (response.status === 429) throw new ApiFailure("RATE_LIMITED");
      if (response.status >= 500) throw new ApiFailure("INTERNAL");
      throw new ApiFailure("FORBIDDEN", "Email or password is incorrect.");
    });
  }

  bindRoute(app, me, (c, { session }) => session
    ? withDb(c.env, async (db) => c.json(await readSessionUser(db, session.userId)))
    : c.json(null), flag);

  bindRoute(app, invite, (c, { session, params, body }) => withDb(c.env, async (db) => {
    const now = c.get("deps").now();
    c.header("Cache-Control", "private, no-store");
    return c.json(await createInvitation(
      db, signedIn(session), params.campaignId, body, accessOrigin(c.env, c.req.url), now, c.get("requestId"), createAccessMailer(db, c.env, now),
    ), 201);
  }), flag);

  bindRoute(app, read, (c, { params }) => withDb(c.env, async (db) =>
    c.json(await readInvitation(db, params.token, c.get("deps").now()))), flag);

  bindRoute(app, accept, (c, { params, body, session }) => {
    const auth = requireAuthProvider(c.get("deps"), provider);
    return withDb(c.env, async (db) => c.json(await acceptInvitation(
      db, params.token, body, c.get("deps").now(), c.get("requestId"), auth.hashPassword.bind(auth), session?.userId ?? null,
    )));
  }, flag);

  bindRoute(app, validate, (c, { params }) => withDb(c.env, async (db) =>
    c.json(await validateResetLink(db, params.token, c.get("deps").now()))), flag);

  bindRoute(app, reset, (c, { params, body }) => {
    const auth = requireAuthProvider(c.get("deps"), provider);
    return withDb(c.env, async (db) => {
      await applyPasswordReset(db, params.token, body.password, c.get("deps").now(), auth.hashPassword.bind(auth));
      return c.body(null, 204);
    });
  }, flag);

  bindRoute(app, listUsers, (c) => withDb(c.env, async (db) => {
    c.header("Cache-Control", "private, no-store");
    return c.json(await listAdminUsers(db));
  }), flag);

  bindRoute(app, issue, (c, { params, session }) => withDb(c.env, async (db) => {
    const now = c.get("deps").now();
    c.header("Cache-Control", "private, no-store");
    return c.json(await issueResetLink(
      db, signedIn(session), params.userId, accessOrigin(c.env, c.req.url), now, createAccessMailer(db, c.env, now),
    ), 201);
  }), flag);

  return app;
}

export default createAuthRoutes();
