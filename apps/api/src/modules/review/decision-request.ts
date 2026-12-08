import { SubmitDecisionInputSchema } from "@bcai/contracts";
import { ApiFailure } from "../../errors.js";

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
  const { kind } = parsed.data;
  if (kind !== "approve" && kind !== "confirm_na") throw new ApiFailure("INVALID_TRANSITION");
  if (form.has("file")) throw new ApiFailure("VALIDATION_FAILED", "This decision does not take an evidence file.");
  return { input: { ...parsed.data, kind }, key };
}
