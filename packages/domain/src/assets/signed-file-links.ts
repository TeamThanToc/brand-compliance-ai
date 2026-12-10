/// <reference lib="webworker" />

const FILE_LINK_TTL_MS = 5 * 60 * 1000;
const BASE64_URL = /^[A-Za-z0-9_-]+$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type FileLinkKind = "inline" | "attachment";

interface VersionFileLink {
  versionId: string;
  kind: FileLinkKind;
}

function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function signedBytes(body: string, userId: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(JSON.stringify(["bcai/version-file/v1", userId, body]));
}

export async function signVersionFileLink(
  key: CryptoKey,
  link: VersionFileLink & { userId: string },
  now: Date,
): Promise<{ token: string; expiresAt: string }> {
  const expires = now.getTime() + FILE_LINK_TTL_MS;
  const body = encode(encoder.encode(JSON.stringify([link.versionId, link.kind, expires])));
  const signature = await crypto.subtle.sign("HMAC", key, signedBytes(body, link.userId));
  return { token: body + "." + encode(new Uint8Array(signature)), expiresAt: new Date(expires).toISOString() };
}

/** The current session supplies the caller. The token never grants access on its own. */
export async function verifyVersionFileLink(
  key: CryptoKey,
  token: string,
  userId: string,
  now: Date,
): Promise<VersionFileLink | null> {
  if (token.length > 1024) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined || !BASE64_URL.test(body) || !BASE64_URL.test(signature)) return null;

  try {
    const mac = decode(signature);
    if (mac.length !== 32 || encode(mac) !== signature) return null;
    if (!(await crypto.subtle.verify("HMAC", key, mac, signedBytes(body, userId)))) return null;

    const claims: unknown = JSON.parse(decoder.decode(decode(body)));
    if (!Array.isArray(claims) || claims.length !== 3) return null;
    const [versionId, kind, expires]: unknown[] = claims;
    if (typeof versionId !== "string" || !versionId || (kind !== "inline" && kind !== "attachment")) return null;
    if (typeof expires !== "number" || !Number.isSafeInteger(expires) || expires <= now.getTime()) return null;
    return { versionId, kind };
  } catch {
    return null;
  }
}
