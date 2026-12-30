import { requestDb } from "../../request-db.js";
import { OrgRoleSchema } from "@bcai/contracts";
import { schema, uuidv7, type Db } from "@bcai/db";
import { betterAuth, type BetterAuthOptions } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getSessionCookie } from "better-auth/cookies";
import { hashPassword } from "better-auth/crypto";
import type { Bindings, Session } from "../../env.js";

type AuthTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type AuthDb = Db | AuthTransaction;

export function authRuntimeConfig() {
  return {
    basePath: "/api/auth",
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12, maxPasswordLength: 128 },
    user: {
      additionalFields: {
        orgRole: { type: "string", defaultValue: "member", input: false },
        displayName: { type: "string", input: false },
      },
    },
    session: {
      expiresIn: 7 * 24 * 60 * 60,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    advanced: {
      database: { generateId: () => uuidv7() },
      useSecureCookies: true,
      defaultCookieAttributes: { httpOnly: true, secure: true, sameSite: "lax" },
    },
    // The sign-in route already holds a persistent, per-email limiter. Keep Better Auth's defaults on other routes.
    rateLimit: { customRules: { "/sign-in/email": false } },
    logger: { disabled: true },
    telemetry: { enabled: false },
  } as const satisfies BetterAuthOptions;
}

export function createBetterAuth(db: AuthDb, baseURL: string, secret: string) {
  return betterAuth({
    ...authRuntimeConfig(),
    baseURL,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
    }),
  });
}

export interface BetterAuthProvider {
  handle(request: Request, env: Bindings, tx?: AuthTransaction): Promise<Response>;
  hashPassword(password: string): Promise<string>;
}

async function useAuth<T>(request: Request, env: Bindings, run: (auth: ReturnType<typeof createBetterAuth>) => Promise<T>, tx?: AuthTransaction): Promise<T> {
  if (!env?.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set");
  const baseURL = env.BETTER_AUTH_URL ?? new URL(request.url).origin;
  if (tx) return run(createBetterAuth(tx, baseURL, env.BETTER_AUTH_SECRET));
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { db, close } = requestDb(env);
  try {
    return await run(createBetterAuth(db, baseURL, env.BETTER_AUTH_SECRET));
  } finally {
    await close();
  }
}

export const authProvider: BetterAuthProvider = {
  handle: (request, env, tx) => useAuth(request, env, async (auth) => {
    const response = await auth.handler(request);
    if (!response.ok || new URL(request.url).pathname !== "/api/auth/sign-in/email") return response;
    // Return the session only via Better Auth's signed, HttpOnly cookie.
    const headers = new Headers(response.headers);
    headers.delete("Content-Length");
    headers.set("Cache-Control", "private, no-store");
    await response.body?.cancel();
    return Response.json({ ok: true }, { headers });
  }, tx),
  hashPassword,
};

export async function resolveAuthSession(request: Request, env: Bindings): Promise<Session | null> {
  if (!getSessionCookie(request) || !env?.BETTER_AUTH_SECRET) return null;
  const session = await useAuth(request, env, (auth) => auth.api.getSession({ headers: request.headers }));
  if (!session) return null;
  const orgRole = OrgRoleSchema.safeParse(session.user.orgRole);
  return orgRole.success ? { userId: session.user.id, orgRole: orgRole.data } : null;
}
