// Owner: M2 (Ownership.md). Gemini adapter over the REST API, no SDK (spikes S2, S3, S7; ADR-022, ADR-033).
// Runs in a Worker or in Node: it needs only `fetch`. The key travels in a header, never in a URL or a message.
import { LlmError, type GenerateRequest, type GenerateResult, type LlmProvider, type ProviderFile, type UploadInput } from "./provider.js";

/** The part of `fetch` the adapter uses, so tests can replace it. */
export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string | Uint8Array | ReadableStream<Uint8Array>;
    signal?: AbortSignal;
    duplex?: "half";
  },
) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;

export interface GeminiOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  /** How long to wait for an uploaded file to leave PROCESSING. */
  processingPollMs?: number;
  processingMaxPolls?: number;
}

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
const DEFAULT_TIMEOUT_MS = 90_000;
/** Finish or block reasons that mean the provider refused to answer: not retried (AI-ML.md §7). */
const BLOCK_REASONS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY", "OTHER"]);

interface GeminiFile {
  name?: string;
  uri?: string;
  mimeType?: string;
  state?: string;
  expirationTime?: string;
  /** Base64 of the lowercase hex SHA-256 digest (measured 2026-12-22, ADR-068). */
  sha256Hash?: string;
}

/** Gemini's `sha256Hash` as lowercase hex; accepts the base64-of-hex form it sends and a base64 raw digest. */
export function sha256Of(value: string | undefined): string | null {
  if (!value) return null;
  if (/^[0-9a-f]{64}$/i.test(value)) return value.toLowerCase();
  let raw: string;
  try {
    raw = atob(value);
  } catch {
    return null;
  }
  if (/^[0-9a-f]{64}$/i.test(raw)) return raw.toLowerCase();
  if (raw.length === 32) return Array.from(raw, (ch) => ch.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return null;
}

export function createGeminiProvider(opts: GeminiOptions): LlmProvider {
  const base = (opts.baseUrl ?? GEMINI_BASE_URL).replace(/\/$/, "");
  const doFetch: FetchLike = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pollMs = opts.processingPollMs ?? 2_000;
  const maxPolls = opts.processingMaxPolls ?? 30;
  const auth = { "x-goog-api-key": opts.apiKey };
  /** Removes the key from any text that could end up in a log or an error. */
  const scrub = (s: string) => (opts.apiKey ? s.split(opts.apiKey).join("[redacted]") : s);

  async function readJson(res: { text(): Promise<string> }): Promise<any> {
    const t = await res.text();
    if (!t) return {};
    try {
      return JSON.parse(t);
    } catch {
      return {};
    }
  }

  function httpError(status: number, body: any, fallback: "provider_error" | "upload_failed"): LlmError {
    const msg = scrub(String(body?.error?.message ?? `HTTP ${status}`));
    if (status === 429) {
      return new LlmError(fallback === "upload_failed" ? "upload_failed" : "rate_limited", `Gemini rate limit: ${msg}`, {
        transient: true,
        retryAfterMs: retryHintMs(body),
        status,
      });
    }
    const transient = status >= 500 || fallback === "upload_failed";
    return new LlmError(fallback, `Gemini HTTP ${status}: ${msg}`, { transient, status });
  }

  function toProviderFile(f: GeminiFile, fallbackMime: string): ProviderFile {
    if (!f.name || !f.uri) throw new LlmError("upload_failed", "Gemini upload returned no file handle", { transient: true });
    const sha256 = sha256Of(f.sha256Hash);
    return {
      ref: f.name,
      uri: f.uri,
      mimeType: f.mimeType ?? fallbackMime,
      expiresAt: f.expirationTime ? new Date(f.expirationTime) : null,
      ...(sha256 ? { sha256 } : {}),
    };
  }

  async function uploadFile(input: UploadInput): Promise<ProviderFile> {
    try {
      const start = await doFetch(`${base}/upload/v1beta/files`, {
        method: "POST",
        headers: {
          ...auth,
          "X-Goog-Upload-Protocol": "resumable",
          "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Header-Content-Length": String(input.sizeBytes),
          "X-Goog-Upload-Header-Content-Type": input.mimeType,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ file: input.displayName ? { display_name: input.displayName } : {} }),
        signal: input.signal,
      });
      if (!start.ok) throw httpError(start.status, await readJson(start), "upload_failed");
      const uploadUrl = start.headers.get("x-goog-upload-url");
      if (!uploadUrl) throw new LlmError("upload_failed", "Gemini upload session has no URL", { transient: true });

      const up = await doFetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Length": String(input.sizeBytes), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
        body: input.body,
        signal: input.signal,
        duplex: "half",
      });
      if (!up.ok) throw httpError(up.status, await readJson(up), "upload_failed");
      let file: GeminiFile = (await readJson(up)).file ?? {};

      // Large PDFs can stay PROCESSING for a moment; a call made before ACTIVE fails.
      for (let i = 0; file.state === "PROCESSING" && i < maxPolls; i++) {
        await sleep(pollMs);
        const res = await doFetch(`${base}/v1beta/${file.name}`, { method: "GET", headers: auth, signal: input.signal });
        if (!res.ok) throw httpError(res.status, await readJson(res), "upload_failed");
        file = await readJson(res);
      }
      if (file.state === "PROCESSING") throw new LlmError("upload_failed", "Gemini file still processing", { transient: true });
      if (file.state === "FAILED") throw new LlmError("upload_failed", "Gemini could not process the file", { transient: false });
      return toProviderFile(file, input.mimeType);
    } catch (e) {
      if (e instanceof LlmError) throw e;
      throw new LlmError("upload_failed", `Gemini upload failed: ${scrub(String((e as Error)?.message ?? e))}`, { transient: true, cause: e });
    }
  }

  async function deleteFile(ref: string, o?: { signal?: AbortSignal }): Promise<void> {
    if (!/^files\/[\w-]+$/.test(ref)) throw new LlmError("provider_error", `not a Gemini file handle: ${ref}`, { transient: false });
    const res = await doFetch(`${base}/v1beta/${ref}`, { method: "DELETE", headers: auth, signal: o?.signal }).catch((e) => {
      throw new LlmError("provider_error", `Gemini delete failed: ${scrub(String(e?.message ?? e))}`, { transient: true, cause: e });
    });
    if (res.ok || res.status === 404) return;
    throw httpError(res.status, await readJson(res), "provider_error");
  }

  async function generate(req: GenerateRequest): Promise<GenerateResult> {
    const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timer = AbortSignal.timeout(timeoutMs);
    const signal = req.signal ? AbortSignal.any([req.signal, timer]) : timer;

    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [
        {
          role: "user",
          parts: req.parts.map((p) => (p.kind === "text" ? { text: p.text } : { fileData: { fileUri: p.uri, mimeType: p.mimeType } })),
        },
      ],
      generationConfig: {
        temperature: 0,
        ...(req.seed === undefined ? {} : { seed: req.seed }),
        responseMimeType: "application/json",
        responseJsonSchema: req.responseSchema,
      },
    };

    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await doFetch(`${base}/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (timer.aborted) throw new LlmError("timeout", `Gemini call exceeded ${timeoutMs} ms`, { transient: true, cause: e });
      throw new LlmError("provider_error", `Gemini call failed: ${scrub(String((e as Error)?.message ?? e))}`, { transient: true, cause: e });
    }

    const json = await readJson(res);
    if (!res.ok) throw httpError(res.status, json, "provider_error");

    const blockReason: string | undefined = json?.promptFeedback?.blockReason;
    if (blockReason) throw new LlmError("blocked", `Gemini blocked the prompt (${blockReason})`, { transient: false });
    const candidate = json?.candidates?.[0];
    const finishReason: string | null = candidate?.finishReason ?? null;
    if (finishReason && BLOCK_REASONS.has(finishReason)) {
      throw new LlmError("blocked", `Gemini refused to answer (${finishReason})`, { transient: false });
    }

    const text: string = (candidate?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new LlmError("invalid_output", `Gemini answer is not JSON (finish reason ${finishReason ?? "none"})`, { transient: true, cause: e });
    }

    return {
      text,
      json: parsed,
      modelId: json?.modelVersion ?? opts.model,
      usage: {
        inputTokens: Number(json?.usageMetadata?.promptTokenCount ?? 0),
        outputTokens: Number(json?.usageMetadata?.candidatesTokenCount ?? 0),
      },
      finishReason,
    };
  }

  return { name: "gemini", modelId: opts.model, uploadFile, deleteFile, generate };
}

/** The provider's retry hint on a 429 ("20s", "1.5s") in milliseconds, or null. */
function retryHintMs(body: any): number | null {
  const details: any[] = Array.isArray(body?.error?.details) ? body.error.details : [];
  const delay = details.find((d) => typeof d?.retryDelay === "string")?.retryDelay as string | undefined;
  const m = delay?.match(/^(\d+(?:\.\d+)?)s$/);
  return m ? Math.round(parseFloat(m[1]!) * 1000) : null;
}
