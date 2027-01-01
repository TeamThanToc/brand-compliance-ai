import { UPLOAD_LIMITS, UploadVersionHeadersSchema } from "@bcai/contracts";
import { nameMatchesType, type AssetMime as FileMime } from "../../../../../packages/domain/src/assets/file-type.js";
import { ApiFailure } from "../../errors.js";

type Bytes = Uint8Array<ArrayBuffer>;

declare const FixedLengthStream: new (length: number) => TransformStream<Bytes, Bytes>;

export interface UploadBucket {
  put(
    key: string,
    body: ReadableStream<Bytes>,
    options: { sha256: string; httpMetadata: { contentType: FileMime } },
  ): Promise<{ size: number } | null>;
}

export function parseUploadHeaders(request: Request) {
  const headers = {
    "content-type": request.headers.get("content-type"),
    "content-length": request.headers.get("content-length"),
    "x-file-name": request.headers.get("x-file-name"),
    "x-file-sha256": request.headers.get("x-file-sha256"),
    "x-page-count": request.headers.get("x-page-count"),
    "idempotency-key": request.headers.get("idempotency-key"),
  };
  const mime = headers["content-type"];
  if (mime !== "image/png" && mime !== "image/jpeg" && mime !== "application/pdf") throw new ApiFailure("FILE_TYPE");
  if (Number(headers["content-length"]) > UPLOAD_LIMITS.assetBytes) throw new ApiFailure("FILE_TOO_LARGE");
  if (mime === "application/pdf" && Number(headers["x-page-count"]) > UPLOAD_LIMITS.assetPages) {
    throw new ApiFailure("TOO_MANY_PAGES");
  }

  const key = headers["idempotency-key"]?.trim();
  const suppliedName = headers["x-file-name"];
  if (!key || key.length > 255 || !suppliedName) throw new ApiFailure("VALIDATION_FAILED");
  let fileName = suppliedName;
  try {
    fileName = decodeURIComponent(suppliedName);
  } catch {
    // A raw filename can contain a percent sign.
  }
  const parsed = UploadVersionHeadersSchema.safeParse({ ...headers, "x-file-name": fileName });
  if (!parsed.success || /[\u0000-\u001f\u007f]/.test(fileName)) throw new ApiFailure("VALIDATION_FAILED");
  if (mime !== "application/pdf" && parsed.data["x-page-count"] !== 1) throw new ApiFailure("VALIDATION_FAILED");
  return {
    mime: parsed.data["content-type"],
    fileName,
    sizeBytes: parsed.data["content-length"],
    sha256: parsed.data["x-file-sha256"],
    pageCount: parsed.data["x-page-count"],
    idempotencyKey: key,
  };
}

export type UploadMetadata = ReturnType<typeof parseUploadHeaders>;

function sniff(bytes: Bytes): FileMime | undefined {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if ([37, 80, 68, 70, 45].every((value, index) => bytes[index] === value)) return "application/pdf";
}

/**
 * Reads the rest of a refused file and drops it. Cancelling the body closes the connection while the browser still
 * sends, and the browser then shows a network error instead of the refusal.
 */
async function discardRest(reader: ReadableStreamDefaultReader<Bytes>, total: number): Promise<void> {
  try {
    while (total <= UPLOAD_LIMITS.assetBytes) {
      const chunk = await reader.read();
      if (chunk.done) return;
      total += chunk.value.byteLength;
    }
    await reader.cancel();
  } catch {
    // The sender is gone: nobody waits for the answer.
  }
}

async function validatedBody(request: Request, upload: UploadMetadata): Promise<ReadableStream<Bytes>> {
  if (!request.body) throw new ApiFailure("VALIDATION_FAILED");
  const reader = request.body.getReader();
  const prefix = new Uint8Array(8);
  const pending: Bytes[] = [];
  let prefixLength = 0;
  let total = 0;

  const count = (size: number) => {
    total += size;
    if (total > UPLOAD_LIMITS.assetBytes) throw new ApiFailure("FILE_TOO_LARGE");
    if (total > upload.sizeBytes) throw new ApiFailure("VALIDATION_FAILED");
  };

  try {
    while (prefixLength < prefix.byteLength) {
      const chunk = await reader.read();
      if (chunk.done) break;
      count(chunk.value.byteLength);
      pending.push(chunk.value);
      const header = chunk.value.subarray(0, prefix.byteLength - prefixLength);
      prefix.set(header, prefixLength);
      prefixLength += header.byteLength;
    }

    if (sniff(prefix) !== upload.mime || !nameMatchesType(upload.fileName, upload.mime)) throw new ApiFailure("FILE_TYPE");
  } catch (error) {
    await discardRest(reader, total);
    throw error;
  }

  return new ReadableStream({
    async pull(controller) {
      const buffered = pending.shift();
      if (buffered) {
        controller.enqueue(buffered);
        return;
      }
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          if (total !== upload.sizeBytes) throw new ApiFailure("VALIDATION_FAILED");
          controller.close();
        } else {
          count(chunk.value.byteLength);
          controller.enqueue(chunk.value);
        }
      } catch (error) {
        void reader.cancel().catch(() => undefined);
        controller.error(error);
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

export async function writeUpload(bucket: UploadBucket, key: string, request: Request, upload: UploadMetadata): Promise<void> {
  const source = await validatedBody(request, upload);
  const abort = new AbortController();
  const fixed = typeof FixedLengthStream === "undefined" ? undefined : new FixedLengthStream(upload.sizeBytes);
  const pumping = fixed && source.pipeTo(fixed.writable, { signal: abort.signal });
  // R2 can reject before it finishes reading. Observe both promises without losing the original error.
  void pumping?.catch(() => undefined);
  try {
    const object = await bucket.put(key, fixed?.readable ?? source, {
      sha256: upload.sha256,
      httpMetadata: { contentType: upload.mime },
    });
    await pumping;
    if (!object || object.size !== upload.sizeBytes) throw new ApiFailure("INTERNAL");
  } catch (error) {
    abort.abort();
    if (!fixed && !source.locked) void source.cancel().catch(() => undefined);
    if (error instanceof Error && /\(10037\)|SHA-256 checksum .*did not match/i.test(error.message)) {
      throw new ApiFailure("HASH_MISMATCH");
    }
    throw error;
  }
}
