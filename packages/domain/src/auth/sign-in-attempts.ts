const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

export interface SignInAttempts {
  failures: number[];
  lockedUntil: number;
}

export function canTrySignIn(attempts: SignInAttempts, now: number) {
  return attempts.lockedUntil <= now;
}

export function addFailedSignIn(attempts: SignInAttempts, now: number): SignInAttempts {
  const failures = [...attempts.failures.filter((at) => at > now - WINDOW_MS), now];
  return { failures, lockedUntil: failures.length >= MAX_FAILURES ? now + WINDOW_MS : 0 };
}

export function nextAttemptExpiry(attempts: SignInAttempts): number {
  return attempts.lockedUntil || (attempts.failures.at(-1) ?? 0) + WINDOW_MS;
}
