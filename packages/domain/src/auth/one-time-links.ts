/// <reference lib="webworker" />

const COMMON_PASSWORDS = new Set(["password1234", "123456789012", "qwertyuiop12", "letmein12345", "iloveyou1234", "nerafinance1"]);

function hex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function newLinkToken() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return hex(new Uint8Array(digest));
}

export function isUsableLink(expiresAt: string, consumedAt: string | null, revokedAt: string | null, now: Date) {
  return consumedAt === null && revokedAt === null && Date.parse(expiresAt) > now.getTime();
}

export function passwordProblem(password: string, email: string) {
  if (password.length < 12 || password.length > 128) return "length";
  if (password.toLowerCase() === email.toLowerCase()) return "email";
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return "common";
  return null;
}
