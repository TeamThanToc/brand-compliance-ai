// Owner: M2 (Ownership.md). The fixed JSON schema of one check's answer (AI-ML.md §4.2). The same Zod schema
// is sent to the model as `responseJsonSchema` (without its bounds) and used to validate the answer (FR-SCORE-04).
import type { CheckType } from "@bcai/contracts";
import { z } from "zod";
import { CONDITION_KINDS } from "./domain.js";

export const OUTPUT_SCHEMA_VERSION = "check-output@2";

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
  /** From the rule, and checked against it. Kept apart from artwork_quote: with one field the model put the artwork's words there. */
  rule_quote: z.string().max(2000).nullable(),
  artwork_quote: z.string().max(2000).nullable(),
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

/** What Checks 02 and 03 copy before they score, for the comparison in code (ADR-072). */
export const ComparisonSchema = z.object({
  printed_numbers: z.array(z.object({ page: z.number().int().min(1), text: z.string().max(2000) })).max(400),
  conditions: z
    .array(
      z.object({
        source: z.enum(["register", "asset"]),
        source_quote: z.string().max(2000),
        fact: z.string().max(500),
        kind: z.enum(CONDITION_KINDS),
        artwork_quote: z.string().max(2000).nullable(),
        page: z.number().int().min(1).nullable(),
        relation: z.enum(["stated", "missing", "contradicted"]),
      }),
    )
    .max(100),
  promises: z.array(z.object({ artwork_quote: z.string().max(2000), page: z.number().int().min(1), register_quote: z.string().max(2000).nullable() })).max(60),
});
export type Comparison = z.infer<typeof ComparisonSchema>;

/** The lists come first: the model answers in this order, so it has copied before it scores. */
export const ComparedOutputSchema = z.object({ ...ComparisonSchema.shape, ...CheckOutputSchema.shape });
export type ComparedOutput = z.infer<typeof ComparedOutputSchema>;

/** Check 01 compares nothing. */
const schemaFor = (checkType: CheckType) => (checkType === "logo" ? CheckOutputSchema : ComparedOutputSchema);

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
const jsonSchema = (checkType: CheckType): Record<string, unknown> => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(schemaFor(checkType), { target: "draft-7" }) as Record<string, unknown>;
  return withoutBounds(schema) as Record<string, unknown>;
};
export const CHECK_OUTPUT_JSON_SCHEMAS: Readonly<Record<CheckType, Record<string, unknown>>> = { logo: jsonSchema("logo"), brand: jsonSchema("brand"), mas: jsonSchema("mas") };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const BOX = ["x", "y", "width", "height"] as const;

/** Below this, a number in a box of fractions is a fraction that overshoots the page, not one on the 0-1000 scale. */
const NATIVE_MIN = 10;

/**
 * Gemini's own boxes run 0-1000, and it sometimes answers on that scale although the prompt asks for fractions.
 * A box that can only be on that scale is divided by 1000; in a box that mixes both, only the numbers that cannot be
 * fractions are (ADR-075). A box that then runs off the page is left as it is, so the schema refuses it.
 */
function toFractions(region: unknown): unknown {
  if (!isRecord(region)) return region;
  const values = BOX.map((key) => region[key]);
  if (!values.every((v): v is number => typeof v === "number" && v >= 0 && v <= 1000)) return region;
  const [x, y, width, height] = values as [number, number, number, number];
  if (!values.some((v) => v > 1)) return region;
  const mixed = values.some((v) => v > 0 && v < 1);
  if (mixed && values.some((v) => v > 1 && v < NATIVE_MIN)) return region;
  const fraction = (v: number) => (mixed && v <= 1 ? v : v / 1000);
  const box = { x: fraction(x), y: fraction(y), width: fraction(width), height: fraction(height) };
  return box.x + box.width <= 1 && box.y + box.height <= 1 ? { ...region, ...box } : region;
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
export function parseCheckOutput(json: unknown, checkType: CheckType): (CheckOutput & Partial<Comparison>) | null {
  const r = schemaFor(checkType).safeParse(withFractions(json));
  return r.success ? r.data : null;
}

/** Why an answer was refused, for the log: field paths and rule names only, never the model's text (FR-SCORE-04). */
export function checkOutputIssues(json: unknown, checkType: CheckType): string[] {
  const r = schemaFor(checkType).safeParse(withFractions(json));
  return r.success ? [] : r.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`);
}
