// Owner: Leader (Ownership.md). Streams a stored file back to a person allowed to read it (ADR-067):
// override evidence, claim sources and guideline PDFs. The caller checks access first; this only
// shapes the response so a stored file can never run as a page on the app's origin.
import type { Bindings } from "./env.js";
import { ApiFailure } from "./errors.js";

export interface StoredObject {
  body: ReadableStream<Uint8Array>;
  size: number;
  httpMetadata?: { contentType?: string };
}

export interface ReadableBucket {
  get(key: string): Promise<StoredObject | null>;
}

/** Only the upload types the app accepts are served under their own type; anything else is a plain download. */
const SERVED_TYPES = new Set(["application/pdf", "image/png", "image/jpeg"]);
const BY_EXTENSION: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };

export function servedType(name: string, stored?: string) {
  const declared = stored?.split(";")[0]?.trim().toLowerCase();
  if (declared && SERVED_TYPES.has(declared)) return declared;
  return BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
}

export function readableBucket(env: Bindings): ReadableBucket {
  const bucket = env?.BUCKET as Partial<ReadableBucket> | undefined;
  if (!bucket || typeof bucket.get !== "function") throw new ApiFailure("INTERNAL");
  return bucket as ReadableBucket;
}

export function storedFileResponse(object: StoredObject, name: string, disposition: "attachment" | "inline", type?: string) {
  const filename = encodeURIComponent(name).replace(/['()*]/g, (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase());
  return new Response(object.body, {
    headers: {
      "Content-Type": type ?? servedType(name, object.httpMetadata?.contentType),
      "Content-Length": String(object.size),
      "Content-Disposition": disposition + "; filename*=UTF-8''" + filename,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'self'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Reads `key` from the store and streams it, or answers NOT_FOUND when the bytes are gone. */
export async function streamStored(env: Bindings, key: string, name: string, disposition: "attachment" | "inline", type?: string) {
  const object = await readableBucket(env).get(key);
  if (!object?.body) throw new ApiFailure("NOT_FOUND");
  return storedFileResponse(object, name, disposition, type);
}
