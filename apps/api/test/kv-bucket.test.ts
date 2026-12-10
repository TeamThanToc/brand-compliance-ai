// Owner: Leader (Ownership.md). The KV file store behaves like the R2 calls the modules use (ADR-064).
import { describe, expect, it } from "vitest";
import { kvBucket, type KvNamespaceLike } from "../src/kv-bucket.js";

/** In-memory KV namespace. Stores bytes; reads back as stream or text. */
function fakeKv() {
  const data = new Map<string, Uint8Array>();
  const toBytes = async (value: string | ReadableStream | ArrayBuffer | Uint8Array) =>
    typeof value === "string" ? new TextEncoder().encode(value)
      : value instanceof ReadableStream ? new Uint8Array(await new Response(value).arrayBuffer())
        : value instanceof Uint8Array ? value : new Uint8Array(value);
  const kv = {
    async get(key: string, options: { type: "stream" | "text" }) {
      const bytes = data.get(key);
      if (!bytes) return null;
      return options.type === "text" ? new TextDecoder().decode(bytes) : new Response(bytes as Uint8Array<ArrayBuffer>).body;
    },
    async put(key: string, value: string | ReadableStream | ArrayBuffer | Uint8Array) {
      data.set(key, await toBytes(value));
    },
    async delete(key: string) {
      data.delete(key);
    },
  } as KvNamespaceLike;
  return { kv, data };
}

const SHA = "a".repeat(62) + "0f";
const now = () => new Date("2026-12-10T08:00:00.000Z");
const streamOf = (bytes: Uint8Array<ArrayBuffer>) => new Response(bytes).body!;

describe("KV file store (ADR-064)", () => {
  it("AC-ASSET-01.1 a streamed upload is stored with its size, type and declared SHA-256", async () => {
    const { kv } = fakeKv();
    const bucket = kvBucket(kv, now);
    const bytes = new Uint8Array(3 * 1024 * 1024).fill(7);
    const put = await bucket.put("versions/v3.png", streamOf(bytes), { sha256: SHA, httpMetadata: { contentType: "image/png" } });
    expect(put.size).toBe(bytes.byteLength);

    const got = await bucket.get("versions/v3.png");
    expect(got?.size).toBe(bytes.byteLength);
    expect(got?.httpMetadata.contentType).toBe("image/png");
    expect(new Uint8Array(await got!.arrayBuffer())).toEqual(bytes);
  });

  it("AC-REL-02.4 head returns the stored SHA-256 as R2 checksum bytes, so the release gate can compare it", async () => {
    const { kv } = fakeKv();
    const bucket = kvBucket(kv, now);
    await bucket.put("versions/v1.pdf", new Blob(["%PDF-1.7"]), { sha256: SHA.toUpperCase() });
    const head = await bucket.head("versions/v1.pdf");
    const hex = [...new Uint8Array(head!.checksums.sha256!)].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(hex).toBe(SHA);
    expect(await bucket.head("missing")).toBeNull();
  });

  it("AC-RULE-01.1 JSON written as text reads back with json()", async () => {
    const bucket = kvBucket(fakeKv().kv, now);
    await bucket.put("guidelines/g1/pages.json", JSON.stringify(["page one", "page two"]), { httpMetadata: { contentType: "application/json" } });
    expect(await (await bucket.get("guidelines/g1/pages.json"))!.json()).toEqual(["page one", "page two"]);
  });

  it("AC-REL-05.1 an export copies a stored file's body into a new key unchanged", async () => {
    const bucket = kvBucket(fakeKv().kv, now);
    await bucket.put("versions/v2.jpg", new Uint8Array([1, 2, 3]), { sha256: SHA });
    const source = await bucket.get("versions/v2.jpg");
    await bucket.put("exports/r1/file.jpg", source!.body, { sha256: SHA });
    expect(new Uint8Array(await (await bucket.get("exports/r1/file.jpg"))!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("AC-ASSET-01.3 a malformed hash is refused before anything is stored", async () => {
    const { kv, data } = fakeKv();
    await expect(kvBucket(kv, now).put("versions/x.png", new Uint8Array([1]), { sha256: "not-a-hash" })).rejects.toThrow();
    expect(data.size).toBe(0);
  });

  it("AC-ASSET-01.3 a refused upload is deleted, bytes and record; a missing file reads as null", async () => {
    const { kv, data } = fakeKv();
    const bucket = kvBucket(kv, now);
    await bucket.put("drafts/d1.png", "x");
    await bucket.delete(["drafts/d1.png"]);
    expect(data.size).toBe(0);
    expect(await bucket.get("drafts/d1.png")).toBeNull();
  });
});
