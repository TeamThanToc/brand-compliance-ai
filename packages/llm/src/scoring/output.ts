// Owner: M2 (Ownership.md). The fixed JSON schema of one check's answer (AI-ML.md §4.2). The same Zod schema
// is sent to the model as `responseJsonSchema` (without its bounds) and used to validate the answer (FR-SCORE-04).
import { z } from "zod";

export const OUTPUT_SCHEMA_VERSION = "check-output@1";

const Region = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
  label: z.string().max(80).optional(),
});

export const ModelFindingSchema = z.object({
  kind: z.enum(["violation", "missing_evidence", "manual_check", "suspected_injection", "unreadable"]),
  rule_code: z.string().max(40).nullable(),
  quote: z.string().max(2000).nullable(),
  evidence: z.string().min(1).max(1000),
  page: z.number().int().min(1),
  region: Region,
  severity: z.enum(["blocking", "major", "minor"]).nullable(),
  confidence: z.number().min(0).max(1),
});
export type ModelFinding = z.infer<typeof ModelFindingSchema>;

export const DetectedMarkSchema = z.object({
  name: z.string().max(120).nullable(),
  page: z.number().int().min(1),
  region: Region,
  matched_allowed_mark: z.string().max(120).nullable(),
  confidence: z.number().min(0).max(1),
});

export const CheckOutputSchema = z.object({
  model_score: z.number().int().min(0).max(100),
  reason: z.string().min(1).max(500),
  uncertainty: z.enum(["low", "medium", "high"]),
  findings: z.array(ModelFindingSchema).max(50),
  unreadable_areas: z.array(z.object({ page: z.number().int().min(1), region: Region, note: z.string().max(300) })).max(20),
  suspected_injection: z.boolean(),
  /** Check 01 only; empty for the other checks. */
  detected_marks: z.array(DetectedMarkSchema).max(30),
});
export type CheckOutput = z.infer<typeof CheckOutputSchema>;

/** Keywords left out of the provider's copy: smaller models refuse a schema with many bounds ("too many states"). */
const BOUNDS = new Set(["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems"]);

function withoutBounds(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutBounds);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(Object.entries(node).filter(([key]) => !BOUNDS.has(key)).map(([key, value]) => [key, withoutBounds(value)]));
}

/**
 * JSON schema for the provider's structured output (without `$schema`, which the provider does not take). It keeps
 * types, enums and required fields; the bounds are checked here, by parseCheckOutput, on every answer (FR-SCORE-04).
 */
export const CHECK_OUTPUT_JSON_SCHEMA: Record<string, unknown> = (() => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(CheckOutputSchema, { target: "draft-7" }) as Record<string, unknown>;
  return withoutBounds(schema) as Record<string, unknown>;
})();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const BOX = ["x", "y", "width", "height"] as const;

/**
 * Gemini's own boxes run 0-1000, and it sometimes answers on that scale although the prompt asks for fractions.
 * A box that can only be on that scale is divided by 1000. A box mixing both scales, or running off the page, is
 * left as it is, so the schema refuses it.
 */
function toFractions(region: unknown): unknown {
  if (!isRecord(region)) return region;
  const values = BOX.map((key) => region[key]);
  if (!values.every((v): v is number => typeof v === "number" && v >= 0 && v <= 1000)) return region;
  const [x, y, width, height] = values as [number, number, number, number];
  const native = values.some((v) => v > 1) && !values.some((v) => v > 0 && v < 1) && x + width <= 1000 && y + height <= 1000;
  return native ? { ...region, x: x / 1000, y: y / 1000, width: width / 1000, height: height / 1000 } : region;
}

function withFractions(json: unknown): unknown {
  if (!isRecord(json)) return json;
  const out = { ...json };
  for (const key of ["findings", "unreadable_areas", "detected_marks"]) {
    const list = out[key];
    if (Array.isArray(list)) out[key] = list.map((item) => (isRecord(item) && "region" in item ? { ...item, region: toFractions(item.region) } : item));
  }
  return out;
}

/** Validates a parsed answer. Returns the output or null when it breaks the schema. */
export function parseCheckOutput(json: unknown): CheckOutput | null {
  const r = CheckOutputSchema.safeParse(withFractions(json));
  return r.success ? r.data : null;
}

/** Why an answer was refused, for the log: field paths and rule names only, never the model's text (FR-SCORE-04). */
export function checkOutputIssues(json: unknown): string[] {
  const r = CheckOutputSchema.safeParse(withFractions(json));
  return r.success ? [] : r.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`);
}
