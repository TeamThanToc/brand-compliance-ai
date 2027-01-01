// Owner: Leader (Ownership.md). The file store on Workers KV (ADR-064), shaped like the subset of the R2
// binding the modules call (put, get, head, delete), so they keep using `env.BUCKET` unchanged.
//
// Each file is two KV entries: the bytes under its key, and a small JSON record under `~meta/<key>` with
// its size, content type and the SHA-256 the caller declared. Bytes are streamed and only counted, never
// hashed or re-encoded, to stay inside the Workers Free CPU limit (Architecture.md §9). KV does not check
// the declared SHA-256 the way R2 does (ADR-034); ADR-064 records what that changes.

/** The calls of a Workers KV namespace binding this store uses. */
export interface KvNamespaceLike {
  get(key: string, options: { type: "stream"; cacheTtl?: number }): Promise<ReadableStream | null>;
  get(key: string, options: { type: "text" }): Promise<string | null>;
  put(key: string, value: string | ReadableStream | ArrayBuffer | Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface StoredObject {
  key: string;
  size: number;
  uploaded: Date;
  httpMetadata: { contentType?: string };
  /** Same shape as R2: the declared SHA-256 as 32 raw bytes, when one was given. */
  checksums: { sha256?: ArrayBuffer };
}

export interface StoredObjectBody extends StoredObject {
  body: ReadableStream<Uint8Array>;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface MetaRecord {
  size: number;
  contentType?: string;
  sha256?: string;
  uploaded: string;
}

type PutValue = string | ReadableStream | Blob | ArrayBuffer | Uint8Array;
type PutOptions = { sha256?: string; httpMetadata?: { contentType?: string } };

const metaKey = (key: string) => "~meta/" + key;
const isSha256 = (value: string) => /^[0-9a-f]{64}$/i.test(value);

function hexToBuffer(hex: string): ArrayBuffer {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes.buffer;
}

function toObject(key: string, meta: MetaRecord): StoredObject {
  return {
    key,
    size: meta.size,
    uploaded: new Date(meta.uploaded),
    httpMetadata: meta.contentType ? { contentType: meta.contentType } : {},
    checksums: meta.sha256 ? { sha256: hexToBuffer(meta.sha256) } : {},
  };
}

/** Passes the bytes through and counts them; no copy, no hashing. */
function counted(stream: ReadableStream): { stream: ReadableStream; size: () => number } {
  let total = 0;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  return { stream: stream.pipeThrough(counter), size: () => total };
}

/** A file read normally takes about a second; on 1 January 2027 three downloads waited up to 132 s for theirs. */
const READ_DEADLINE_MS = 8_000;
/** The bytes under a key never change (every upload gets its own key), so the edge may keep them for an hour. */
const BODY_CACHE_SECONDS = 3_600;

/** The store did not answer in time. The API answers INTERNAL and the screen offers to load the file again. */
export class FileStoreTimeout extends Error {
  constructor(step: string) {
    super(`The file store did not answer in time (${step})`);
    this.name = "FileStoreTimeout";
  }
}

export interface KvBucketOptions {
  readDeadlineMs?: number;
  log?: (event: string, fields: Record<string, unknown>) => void;
}

export function kvBucket(kv: KvNamespaceLike, now: () => Date = () => new Date(), options: KvBucketOptions = {}) {
  const deadlineMs = options.readDeadlineMs ?? READ_DEADLINE_MS;

  /** Waits for one read, at most until the deadline. `late` closes an answer that arrives after it. */
  async function inTime<T>(step: "meta" | "body", read: Promise<T>, late?: (value: T) => void): Promise<T> {
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expired = false;
    void read.then((value) => { if (expired) late?.(value); }, () => undefined);
    try {
      return await Promise.race([
        read,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            expired = true;
            options.log?.("file_store_timeout", { step, ms: Date.now() - started });
            reject(new FileStoreTimeout(step));
          }, deadlineMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function readMeta(key: string): Promise<MetaRecord | null> {
    const text = await inTime("meta", kv.get(metaKey(key), { type: "text" }));
    if (text === null) return null;
    try {
      return JSON.parse(text) as MetaRecord;
    } catch {
      return null;
    }
  }

  return {
    async put(key: string, value: PutValue, options: PutOptions = {}): Promise<StoredObject> {
      if (options.sha256 !== undefined && !isSha256(options.sha256)) throw new TypeError("sha256 must be 64 hex characters");
      let size: () => number;
      if (typeof value === "string") {
        const bytes = new TextEncoder().encode(value);
        await kv.put(key, bytes);
        size = () => bytes.byteLength;
      } else if (value instanceof ReadableStream || value instanceof Blob) {
        const source = counted(value instanceof Blob ? value.stream() : value);
        await kv.put(key, source.stream);
        size = source.size;
      } else {
        await kv.put(key, value);
        size = () => value.byteLength;
      }
      const meta: MetaRecord = {
        size: size(),
        contentType: options.httpMetadata?.contentType,
        sha256: options.sha256?.toLowerCase(),
        uploaded: now().toISOString(),
      };
      await kv.put(metaKey(key), JSON.stringify(meta));
      return toObject(key, meta);
    },

    async head(key: string): Promise<StoredObject | null> {
      const meta = await readMeta(key);
      return meta ? toObject(key, meta) : null;
    },

    async get(key: string): Promise<StoredObjectBody | null> {
      const meta = await readMeta(key);
      if (!meta) return null;
      const body = await inTime("body", kv.get(key, { type: "stream", cacheTtl: BODY_CACHE_SECONDS }), (late) => void late?.cancel().catch(() => undefined));
      if (!body) return null;
      const response = () => new Response(body);
      return {
        ...toObject(key, meta),
        body,
        text: () => response().text(),
        json: <T>() => response().json() as Promise<T>,
        arrayBuffer: () => response().arrayBuffer(),
      };
    },

    async delete(keys: string | string[]): Promise<void> {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        await kv.delete(metaKey(key));
        await kv.delete(key);
      }
    },
  };
}

export type KvBucket = ReturnType<typeof kvBucket>;
