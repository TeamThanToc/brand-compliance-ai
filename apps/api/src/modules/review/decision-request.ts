import { Sha256Schema, SubmitDecisionInputSchema, UPLOAD_LIMITS } from "@bcai/contracts";
import { ApiFailure } from "../../errors.js";
import type { Bindings } from "../../env.js";

const MIME_SIGNATURES = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/jpeg": [0xff, 0xd8, 0xff],
} as const;

type EvidenceType = keyof typeof MIME_SIGNATURES;

export type DecisionEvidence = { file: File; contentType: EvidenceType; sha256?: string };

export async function readDecisionRequest(request: Request) {
  const key = request.headers.get("idempotency-key")?.trim();
  if (!key || key.length < 8 || key.length > 255) throw new ApiFailure("VALIDATION_FAILED", "Send a valid Idempotency-Key.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;")) {
    throw new ApiFailure("VALIDATION_FAILED", "Send a multipart decision with a JSON meta part.");
  }

  let form: FormData;
  let meta: unknown;
  try {
    form = await request.formData();
    const fields = form.getAll("meta");
    const field = fields[0];
    if (fields.length !== 1 || field === undefined || (typeof field === "string" ? field.length : field.size) > 65_536) {
      throw new Error("invalid meta part");
    }
    meta = JSON.parse(typeof field === "string" ? field : await field.text());
  } catch {
    throw new ApiFailure("VALIDATION_FAILED", "Send one valid JSON meta part.");
  }

  const parsed = SubmitDecisionInputSchema.safeParse(meta);
  if (!parsed.success) throw new ApiFailure("VALIDATION_FAILED");
  const attachments = form.getAll("file");
  const file = attachments[0];
  if (attachments.length > 1 || typeof file === "string" || (file && parsed.data.kind !== "override")) {
    throw new ApiFailure("VALIDATION_FAILED", "Only an override accepts a single evidence file.");
  }
  if (!file) return { input: parsed.data, key, evidence: undefined };
  if (file.size > UPLOAD_LIMITS.evidenceBytes) throw new ApiFailure("FILE_TOO_LARGE");
  if (!file.name.trim() || file.name.length > 255) throw new ApiFailure("VALIDATION_FAILED", "Send a valid evidence filename.");

  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const contentType = (Object.keys(MIME_SIGNATURES) as EvidenceType[])
    .find((type) => MIME_SIGNATURES[type].every((byte, index) => header[index] === byte));
  if (!contentType || (file.type && file.type !== contentType && file.type !== "application/octet-stream")) {
    throw new ApiFailure("FILE_TYPE");
  }
  const hashHeader = request.headers.get("x-file-sha256");
  const hash = Sha256Schema.optional().safeParse(hashHeader ?? undefined);
  if (!hash.success) throw new ApiFailure("VALIDATION_FAILED", "Send a valid evidence SHA-256.");
  const evidence: DecisionEvidence = { file, contentType, sha256: hash.data };
  return { input: parsed.data, key, evidence };
}

export type EvidenceBucket = {
  put(key: string, value: ArrayBuffer | ReadableStream<Uint8Array>, options: { sha256?: string; httpMetadata: { contentType: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
};

export function getEvidenceBucket(env: Bindings): EvidenceBucket {
  const bucket = env.BUCKET as (NonNullable<Bindings["BUCKET"]> & Partial<EvidenceBucket>) | undefined;
  if (!bucket || typeof bucket.put !== "function" || typeof bucket.delete !== "function") {
    throw new Error("Evidence storage is not bound");
  }
  return bucket as EvidenceBucket;
}
