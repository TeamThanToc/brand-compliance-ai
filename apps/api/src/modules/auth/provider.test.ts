import { describe, expect, it } from "vitest";
import { authRuntimeConfig } from "./provider.js";

describe("FR-AUTH-01 Better Auth configuration", () => {
  it("AC-AUTH-01.1 uses secure seven-day database sessions and prevents self-sign-up", () => {
    const options = authRuntimeConfig();
    expect(options.session).toMatchObject({ expiresIn: 7 * 24 * 60 * 60, disableSessionRefresh: true, cookieCache: { enabled: false } });
    expect(options.emailAndPassword).toMatchObject({ enabled: true, disableSignUp: true });
    expect(options.advanced).toMatchObject({
      useSecureCookies: true,
      defaultCookieAttributes: { httpOnly: true, secure: true, sameSite: "lax" },
    });
  });
});
