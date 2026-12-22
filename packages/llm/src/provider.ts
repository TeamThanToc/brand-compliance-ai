// Owner: M2 (Ownership.md). The provider interface every model adapter implements (Architecture.md §4, AI-ML.md §2).
// Scoring (M2) and rule extraction (M6) call only this interface; switching provider is an adapter plus
// configuration (`LLM_PROVIDER`, `LLM_MODEL`, ADR-022).
import type { RunErrorCode } from "@bcai/contracts";

/** A file as the provider's file store holds it (ADR-033). `ref` is what we store in `provider_file.file_ref`. */
export interface ProviderFile {
  ref: string;
  uri: string;
  mimeType: string;
  expiresAt: Date | null;
  /** Lowercase hex SHA-256 of the bytes the provider received, when it reports one (ADR-068). */
  sha256?: string;
}

export interface UploadInput {
  /** Streamed as is: no base64, no buffering, no parsing (FR-SCORE-02). An R2 object body fits here. */
  body: ReadableStream<Uint8Array> | Uint8Array;
  sizeBytes: number;
  mimeType: string;
  /** Never a person's or campaign's name (FR-SCORE-03); a version id is fine. */
  displayName?: string;
  signal?: AbortSignal;
}

/** Data parts go to the model as content, never concatenated into the instructions (AI-ML.md §5). */
export type DataPart = { kind: "text"; text: string } | { kind: "file"; uri: string; mimeType: string };

export interface GenerateRequest {
  /** Static, versioned instructions (a prompt file). */
  system: string;
  /** Asset, caption, claims and rules. */
  parts: DataPart[];
  /** JSON schema the answer must follow. */
  responseSchema: Record<string, unknown>;
  seed?: number;
  /** Call timeout; FR-SCORE-03 uses 90 s. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface GenerateResult {
  /** Raw answer text, stored in R2 for reproduction (FR-SCORE-06). */
  text: string;
  /** Parsed JSON; validation against the output schema is the caller's job (FR-SCORE-04). */
  json: unknown;
  /** The model that actually answered, stored as `model_id`. */
  modelId: string;
  usage: { inputTokens: number; outputTokens: number };
  finishReason: string | null;
}

export interface LlmProvider {
  /** Stored as `provider_file.provider` and `ai_usage_day.provider`. */
  readonly name: string;
  /** The configured model (`LLM_MODEL`). */
  readonly modelId: string;
  uploadFile(input: UploadInput): Promise<ProviderFile>;
  /** Idempotent: a file the provider has already removed counts as deleted. */
  deleteFile(ref: string, opts?: { signal?: AbortSignal }): Promise<void>;
  generate(req: GenerateRequest): Promise<GenerateResult>;
}

/** The same values as `check_run.error_code`. Adapters never raise `quota_reached`; our own limiter does (FR-SCORE-11). */
export type LlmErrorCode = RunErrorCode;

/**
 * The only error an adapter throws. `transient` says whether FR-SCORE-08 retries it; `retryAfterMs` carries the
 * provider's hint on a 429. Messages never hold the API key or the provider's raw response.
 */
export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly transient: boolean;
  readonly retryAfterMs: number | null;
  readonly status: number | null;

  constructor(code: LlmErrorCode, message: string, opts: { transient: boolean; retryAfterMs?: number | null; status?: number | null; cause?: unknown }) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = "LlmError";
    this.code = code;
    this.transient = opts.transient;
    this.retryAfterMs = opts.retryAfterMs ?? null;
    this.status = opts.status ?? null;
  }
}
