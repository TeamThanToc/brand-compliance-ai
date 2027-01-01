import { describe, expect, it, vi } from "vitest";
import { parseUploadHeaders, writeUpload } from "./upload.js";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
const pdf = new TextEncoder().encode("%PDF-1.7");
const sha256 = "0".repeat(64);

function request(body: Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) {
  return new Request("https://assets.example.com/api/assets/asset/versions", {
    method: "POST",
    headers: {
      "content-type": "image/png",
      "content-length": String(body.byteLength),
      "x-file-name": "sample.png",
      "x-file-sha256": sha256,
      "x-page-count": "1",
      "idempotency-key": "test-upload",
      ...headers,
    },
    body,
  });
}

describe("FR-ASSET-01 binary validation at the upload boundary", () => {
  it("AC-ASSET-01.2 refuses oversized files and PDF page counts before storage", () => {
    expect(() => parseUploadHeaders(request(pdf, { "content-length": String(21 * 1024 * 1024) })))
      .toThrow(expect.objectContaining({ code: "FILE_TOO_LARGE" }));
    expect(() => parseUploadHeaders(request(pdf, { "content-type": "application/pdf", "x-file-name": "sample.pdf", "x-page-count": "21" })))
      .toThrow(expect.objectContaining({ code: "TOO_MANY_PAGES" }));
  });

  it("AC-ASSET-01.2 refuses PDF bytes disguised as a PNG before storing anything", async () => {
    const upload = request(pdf);
    const put = vi.fn();
    await expect(writeUpload({ put }, "fake-object", upload, parseUploadHeaders(upload)))
      .rejects.toMatchObject({ code: "FILE_TYPE" });
    expect(put).not.toHaveBeenCalled();
  });

  it("AC-ASSET-01.2 reads a refused file to its end, so the connection stays open for the answer", async () => {
    const chunks = [pdf, new Uint8Array(1024), new Uint8Array(1024)];
    const size = chunks.reduce((n, c) => n + c.byteLength, 0);
    let sent = 0;
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks[sent];
        if (!chunk) return controller.close();
        sent++;
        controller.enqueue(chunk);
      },
      cancel,
    }, { highWaterMark: 0 });
    const upload = new Request("https://assets.example.com/api/assets/asset/versions", {
      method: "POST", headers: request(pdf, { "content-length": String(size) }).headers, body, duplex: "half",
    } as RequestInit);
    await expect(writeUpload({ put: vi.fn() }, "fake-object", upload, parseUploadHeaders(upload))).rejects.toMatchObject({ code: "FILE_TYPE" });
    expect(sent).toBe(chunks.length);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("AC-ASSET-01.3 forwards the browser checksum to R2 and maps its rejection", async () => {
    const upload = request(png);
    const put = vi.fn(async (_key: string, body: ReadableStream<Uint8Array>) => {
      await new Response(body).arrayBuffer();
      throw new Error("put: The SHA-256 checksum you specified did not match what we received. (10037)");
    });
    await expect(writeUpload({ put }, "fake-object", upload, parseUploadHeaders(upload)))
      .rejects.toMatchObject({ code: "HASH_MISMATCH" });
    expect(put).toHaveBeenCalledWith("fake-object", expect.any(ReadableStream), {
      sha256,
      httpMetadata: { contentType: "image/png" },
    });
  });
});
