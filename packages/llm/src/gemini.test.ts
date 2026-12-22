// Owner: M2 (Ownership.md). The Gemini adapter against a recorded fake of the REST API: no network, no key.
import { describe, expect, it } from "vitest";
import { createGeminiProvider, type FetchLike } from "./gemini.js";
import { createLlmProvider } from "./config.js";
import { LlmError } from "./provider.js";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Reply = { status: number; json?: unknown; headers?: Record<string, string> };

/** A fetch that records every request and answers from a queue of replies. */
function fakeFetch(replies: Reply[]) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    const r = replies.shift();
    if (!r) throw new Error(`unexpected request ${init.method} ${url}`);
    const headers = new Map(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: { get: (n: string) => headers.get(n.toLowerCase()) ?? null },
      text: async () => (r.json === undefined ? "" : JSON.stringify(r.json)),
    };
  };
  return { fetch, calls };
}

const KEY = "test-key-not-real";
const fileJson = (state = "ACTIVE") => ({
  file: {
    name: "files/abc123",
    uri: "https://generativelanguage.googleapis.com/v1beta/files/abc123",
    mimeType: "application/pdf",
    state,
    expirationTime: "2026-12-09T10:00:00Z",
  },
});
const okAnswer = (text: string, finishReason = "STOP") => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason }],
  usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 80 },
  modelVersion: "gemini-2.5-flash",
});

function provider(replies: Reply[]) {
  const f = fakeFetch(replies);
  const p = createGeminiProvider({ apiKey: KEY, model: "gemini-2.5-flash", fetch: f.fetch, sleep: async () => {} });
  return { p, ...f };
}

describe("Gemini adapter: file store (ADR-033)", () => {
  it("uploads with the resumable protocol, streaming the body as is, and returns the handle", async () => {
    const body = new Uint8Array([1, 2, 3, 4]);
    const { p, calls } = provider([
      { status: 200, headers: { "x-goog-upload-url": "https://upload.example.com/session/1" } },
      { status: 200, json: fileJson() },
    ]);
    const file = await p.uploadFile({ body, sizeBytes: 4, mimeType: "application/pdf", displayName: "version-1" });

    expect(file).toEqual({
      ref: "files/abc123",
      uri: "https://generativelanguage.googleapis.com/v1beta/files/abc123",
      mimeType: "application/pdf",
      expiresAt: new Date("2026-12-09T10:00:00Z"),
    });
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/upload/v1beta/files");
    expect(calls[0]!.headers["X-Goog-Upload-Protocol"]).toBe("resumable");
    expect(calls[0]!.headers["X-Goog-Upload-Header-Content-Length"]).toBe("4");
    expect(calls[0]!.headers["x-goog-api-key"]).toBe(KEY);
    expect(calls[1]!.url).toBe("https://upload.example.com/session/1");
    expect(calls[1]!.headers["X-Goog-Upload-Command"]).toBe("upload, finalize");
    expect(calls[1]!.body).toBe(body); // passed through, never copied or base64-encoded
  });

  it("AC-SCORE-02.3 returns the SHA-256 the provider computed, decoded from its base64 form", async () => {
    const hex = "c65066134f06c91eccaac38dea42abbcb058fa0c97c40f96765ab5594ac6ac5a";
    const json = { file: { ...fileJson().file, sha256Hash: btoa(hex) } };
    const { p } = provider([
      { status: 200, headers: { "x-goog-upload-url": "https://upload.example.com/session/1" } },
      { status: 200, json },
    ]);
    const file = await p.uploadFile({ body: new Uint8Array(4), sizeBytes: 4, mimeType: "application/pdf" });
    expect(file.sha256).toBe(hex);
  });

  it("waits while the provider is still processing the file", async () => {
    const { p, calls } = provider([
      { status: 200, headers: { "x-goog-upload-url": "https://upload.example.com/session/1" } },
      { status: 200, json: fileJson("PROCESSING") },
      { status: 200, json: fileJson("PROCESSING").file },
      { status: 200, json: fileJson("ACTIVE").file },
    ]);
    const file = await p.uploadFile({ body: new Uint8Array(1), sizeBytes: 1, mimeType: "application/pdf" });
    expect(file.ref).toBe("files/abc123");
    expect(calls.map((c) => c.method)).toEqual(["POST", "POST", "GET", "GET"]);
  });

  it("an upload the provider refuses is a transient upload_failed error", async () => {
    const { p } = provider([{ status: 503, json: { error: { message: "unavailable" } } }]);
    await expect(p.uploadFile({ body: new Uint8Array(1), sizeBytes: 1, mimeType: "application/pdf" })).rejects.toMatchObject({
      code: "upload_failed",
      transient: true,
    });
  });

  it("deletes the file by its handle; a file the provider already removed counts as deleted", async () => {
    const { p, calls } = provider([{ status: 200, json: {} }, { status: 404, json: { error: { message: "not found" } } }]);
    await p.deleteFile("files/abc123");
    await p.deleteFile("files/abc123");
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "DELETE https://generativelanguage.googleapis.com/v1beta/files/abc123",
      "DELETE https://generativelanguage.googleapis.com/v1beta/files/abc123",
    ]);
  });
});

describe("Gemini adapter: one call", () => {
  it("a call references the uploaded file by its handle; instructions stay apart from the data parts", async () => {
    const { p, calls } = provider([{ status: 200, json: okAnswer('{"model_score": 80}') }]);
    const out = await p.generate({
      system: "You are a compliance checker.",
      parts: [
        { kind: "file", uri: "https://generativelanguage.googleapis.com/v1beta/files/abc123", mimeType: "application/pdf" },
        { kind: "text", text: "Caption: Save 3% today" },
      ],
      responseSchema: { type: "object" },
      seed: 7,
    });

    expect(out).toEqual({
      text: '{"model_score": 80}',
      json: { model_score: 80 },
      modelId: "gemini-2.5-flash",
      usage: { inputTokens: 1200, outputTokens: 80 },
      finishReason: "STOP",
    });
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    const sent = JSON.parse(calls[0]!.body as string);
    expect(sent.systemInstruction).toEqual({ parts: [{ text: "You are a compliance checker." }] });
    expect(sent.contents).toEqual([
      {
        role: "user",
        parts: [
          { fileData: { fileUri: "https://generativelanguage.googleapis.com/v1beta/files/abc123", mimeType: "application/pdf" } },
          { text: "Caption: Save 3% today" },
        ],
      },
    ]);
    expect(sent.generationConfig).toEqual({ temperature: 0, seed: 7, responseMimeType: "application/json", responseJsonSchema: { type: "object" } });
    expect(sent.tools).toBeUndefined();
  });

  it("maps a 429 to rate_limited with the provider's retry hint", async () => {
    const { p } = provider([
      { status: 429, json: { error: { message: "quota", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "20s" }] } } },
    ]);
    const err = await p.generate({ system: "s", parts: [], responseSchema: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ code: "rate_limited", transient: true, retryAfterMs: 20_000 });
  });

  it("maps 5xx to a transient provider_error and other 4xx to a permanent one", async () => {
    const a = await provider([{ status: 500, json: { error: { message: "boom" } } }]).p.generate({ system: "s", parts: [], responseSchema: {} }).catch((e) => e);
    expect(a).toMatchObject({ code: "provider_error", transient: true });
    const b = await provider([{ status: 400, json: { error: { message: "bad" } } }]).p.generate({ system: "s", parts: [], responseSchema: {} }).catch((e) => e);
    expect(b).toMatchObject({ code: "provider_error", transient: false });
  });

  it("a safety block or a blocked prompt is not retried", async () => {
    const a = await provider([{ status: 200, json: { promptFeedback: { blockReason: "SAFETY" } } }]).p.generate({ system: "s", parts: [], responseSchema: {} }).catch((e) => e);
    expect(a).toMatchObject({ code: "blocked", transient: false });
    const b = await provider([{ status: 200, json: okAnswer("", "SAFETY") }]).p.generate({ system: "s", parts: [], responseSchema: {} }).catch((e) => e);
    expect(b).toMatchObject({ code: "blocked", transient: false });
  });

  it("output that is not JSON is a transient invalid_output error", async () => {
    const err = await provider([{ status: 200, json: okAnswer("not json") }]).p.generate({ system: "s", parts: [], responseSchema: {} }).catch((e) => e);
    expect(err).toMatchObject({ code: "invalid_output", transient: true });
  });

  it("a call that takes longer than its timeout is a transient timeout error", async () => {
    const slow: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const p = createGeminiProvider({ apiKey: KEY, model: "m", fetch: slow });
    const err = await p.generate({ system: "s", parts: [], responseSchema: {}, timeoutMs: 10 }).catch((e) => e);
    expect(err).toMatchObject({ code: "timeout", transient: true });
  });

  it("never puts the API key in a URL or an error message", async () => {
    const { p, calls } = provider([{ status: 403, json: { error: { message: `API key ${KEY} not valid` } } }]);
    const err = await p.generate({ system: "s", parts: [], responseSchema: {} }).catch((e) => e);
    expect(calls[0]!.url).not.toContain(KEY);
    expect(String(err.message)).not.toContain(KEY);
  });
});

describe("provider from configuration (ADR-022)", () => {
  it("LLM_PROVIDER and LLM_MODEL choose the adapter and the model without a code change", () => {
    const p = createLlmProvider({ LLM_PROVIDER: "gemini", LLM_MODEL: "gemini-2.5-flash-lite", GEMINI_API_KEY: KEY });
    expect(p.name).toBe("gemini");
    expect(p.modelId).toBe("gemini-2.5-flash-lite");
  });

  it("refuses an unknown provider or a missing key", () => {
    expect(() => createLlmProvider({ LLM_PROVIDER: "other", LLM_MODEL: "m", GEMINI_API_KEY: KEY })).toThrow(/LLM_PROVIDER/);
    expect(() => createLlmProvider({ LLM_PROVIDER: "gemini", LLM_MODEL: "m" })).toThrow(/GEMINI_API_KEY/);
    expect(() => createLlmProvider({ LLM_PROVIDER: "gemini", GEMINI_API_KEY: KEY })).toThrow(/LLM_MODEL/);
  });
});
