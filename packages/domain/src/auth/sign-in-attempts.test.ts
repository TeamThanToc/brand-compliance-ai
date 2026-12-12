import { expect, it } from "vitest";
import { addFailedSignIn, canTrySignIn, type SignInAttempts } from "./sign-in-attempts.js";

it("AC-AUTH-01.2 blocks the sixth attempt for fifteen minutes after the fifth recent failure", () => {
  const start = new Date("2026-12-07T10:00:00Z").getTime();
  const minute = 60_000;
  let attempts: SignInAttempts = { failures: [], lockedUntil: 0 };
  for (let i = 0; i < 5; i++) {
    const now = start + i * minute;
    expect(canTrySignIn(attempts, now)).toBe(true);
    attempts = addFailedSignIn(attempts, now);
  }
  expect(canTrySignIn(attempts, start + 5 * minute)).toBe(false);
  expect(canTrySignIn(attempts, start + 19 * minute - 1)).toBe(false);
  expect(canTrySignIn(attempts, start + 19 * minute)).toBe(true);
});
