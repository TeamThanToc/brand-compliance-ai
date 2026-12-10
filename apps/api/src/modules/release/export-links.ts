// Owner: M4 (Ownership.md). Short-lived HMAC-signed download tokens for release export files (FR-REL-05, Cybersecurity T9).
const EXPORT_LINK_TTL_MS = 5 * 60 * 1000;
const BASE64_URL = /^[A-Za-z0-9_-]+$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type ExportFileKind = "asset" | "manifest" | "summary";

function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function signedBytes(body: string, userId: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(JSON.stringify(["bcai/release-export/v1", userId, body]));
}

export async function signReleaseExportLink(
  key: CryptoKey,
  link: { releaseId: string; kind: ExportFileKind; userId: string },
  now: Date,
): Promise<string> {
  const expires = now.getTime() + EXPORT_LINK_TTL_MS;
  const body = encode(encoder.encode(JSON.stringify([link.releaseId, link.kind, expires])));
  const signature = await crypto.subtle.sign("HMAC", key, signedBytes(body, link.userId));
  return body + "." + encode(new Uint8Array(signature));
}

export async function verifyReleaseExportLink(
  key: CryptoKey,
  token: string,
  userId: string,
  now: Date,
): Promise<{ releaseId: string; kind: ExportFileKind } | null> {
  if (token.length > 1024) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined || !BASE64_URL.test(body) || !BASE64_URL.test(signature)) return null;

  try {
    const mac = decode(signature);
    if (mac.length !== 32 || encode(mac) !== signature) return null;
    if (!(await crypto.subtle.verify("HMAC", key, mac, signedBytes(body, userId)))) return null;

    const claims: unknown = JSON.parse(decoder.decode(decode(body)));
    if (!Array.isArray(claims) || claims.length !== 3) return null;
    const [releaseId, kind, expires]: unknown[] = claims;
    if (typeof releaseId !== "string" || !releaseId || (kind !== "asset" && kind !== "manifest" && kind !== "summary")) return null;
    if (typeof expires !== "number" || !Number.isSafeInteger(expires) || expires <= now.getTime()) return null;
    return { releaseId, kind };
  } catch {
    return null;
  }
}
