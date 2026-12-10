import { describe, expect, it } from "vitest";
import { isUsableLink, newLinkToken, passwordProblem, tokenHash } from "./one-time-links.js";

const now = new Date("2026-12-07T10:00:00Z");

describe("FR-AUTH-03 and FR-AUTH-04 one-time links and password rules", () => {
  it("AC-AUTH-03.2 rejects a used, revoked or expired invitation", () => {
    const expiresAt = "2026-12-14T10:00:00Z";
    expect(isUsableLink(expiresAt, null, null, now)).toBe(true);
    expect(isUsableLink(expiresAt, now.toISOString(), null, now)).toBe(false);
    expect(isUsableLink(expiresAt, null, now.toISOString(), now)).toBe(false);
    expect(isUsableLink(now.toISOString(), null, null, now)).toBe(false);
  });

  it("AC-AUTH-04.1 produces distinct tokens and matches a copyable link by hash", async () => {
    const first = newLinkToken();
    const second = newLinkToken();
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(first).not.toEqual(second);
    expect(await tokenHash(first)).not.toEqual(first);
    expect(await tokenHash(first)).not.toEqual(await tokenHash(second));
  });

  it("AC-AUTH-03.1 accepts a strong password and rejects the email and common passwords", () => {
    const email = "sample@example.com";
    expect(passwordProblem("fictional-owl-75-river", email)).toBeNull();
    expect(passwordProblem("SAMPLE@example.com", email)).toBe("email");
    expect(passwordProblem("password1234", email)).toBe("common");
    expect(passwordProblem("short", email)).toBe("length");
  });
});
