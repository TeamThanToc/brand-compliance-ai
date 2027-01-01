// Owner: Leader (Ownership.md). Builds openapi.json from the route table. The gatekeeper compares
// it with main using oasdiff; only additive changes pass without the contract lane (Process.md §6).
//   tsx scripts/openapi.ts          write openapi.json
//   tsx scripts/openapi.ts --check  exit 1 if openapi.json is out of date
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { allRoutes, API_ERROR_STATUS, ApiErrorSchema, COMMON_ERRORS, type RouteDef } from "../src/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../openapi.json");

const json = (schema: z.ZodType, io: "input" | "output") =>
  z.toJSONSchema(schema, { io, unrepresentable: "any", target: "openapi-3.0" }) as Record<string, unknown>;

const openapiPath = (p: string) => p.replace(/:(\w+)/g, "{$1}");

function parameters(r: RouteDef) {
  const out: unknown[] = [];
  const add = (where: "path" | "query" | "header", obj: z.ZodObject | undefined) => {
    if (!obj) return;
    const s = json(obj, "input") as { properties?: Record<string, unknown>; required?: string[] };
    for (const [name, schema] of Object.entries(s.properties ?? {})) {
      out.push({ name, in: where, required: where === "path" || (s.required ?? []).includes(name), schema });
    }
  };
  add("path", r.params);
  add("query", r.query);
  if (r.body?.kind === "binary") add("header", r.body.headers);
  if (r.idempotent) out.push({ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8 } });
  return out;
}

function requestBody(r: RouteDef) {
  const b = r.body;
  if (!b) return undefined;
  if (b.kind === "json") return { required: !b.optional, content: { "application/json": { schema: json(b.schema, "input") } } };
  if (b.kind === "binary")
    return {
      required: true,
      description: `Raw file bytes, at most ${b.maxBytes} bytes, with Content-Length.`,
      content: Object.fromEntries(b.contentTypes.map((t) => [t, { schema: { type: "string", format: "binary" } }])),
    };
  return {
    required: true,
    description: `Multipart form: \`meta\` (JSON) and ${b.fileRequired ? "a required" : "an optional"} \`file\` part (${b.contentTypes.join(", ")}, at most ${b.maxBytes} bytes).`,
    content: {
      "multipart/form-data": {
        schema: {
          type: "object",
          required: b.fileRequired ? ["meta", "file"] : ["meta"],
          properties: { meta: json(b.meta, "input"), file: { type: "string", format: "binary" } },
        },
      },
    },
  };
}

function responses(r: RouteDef) {
  const res: Record<string, unknown> = {};
  const { status, schema, contentType } = r.success;
  if (contentType) res[status] = { description: "File", content: { [contentType]: { schema: { type: "string", format: "binary" } } } };
  else if (schema) res[status] = { description: "OK", content: { "application/json": { schema: json(schema, "output") } } };
  else res[status] = { description: "No content" };
  const codes = [...new Set([...r.errors, ...COMMON_ERRORS])];
  const byStatus = new Map<number, string[]>();
  for (const c of codes) byStatus.set(API_ERROR_STATUS[c], [...(byStatus.get(API_ERROR_STATUS[c]) ?? []), c]);
  for (const [s, list] of [...byStatus].sort((a, b) => a[0] - b[0])) {
    res[s] = {
      description: list.join(", "),
      content: { "application/json": { schema: { ...json(ApiErrorSchema, "output"), "x-error-codes": list } } },
    };
  }
  return res;
}

const paths: Record<string, Record<string, unknown>> = {};
for (const r of allRoutes as readonly RouteDef[]) {
  const p = openapiPath(r.path);
  paths[p] ??= {};
  paths[p][r.method.toLowerCase()] = {
    operationId: r.operationId,
    tags: [r.owner],
    summary: `${r.fr.join(", ")}${r.screens ? ` · ${r.screens.join(", ")}` : ""}`,
    "x-owner": r.owner,
    "x-access": r.access,
    ...(r.provider ? { "x-provider": r.provider } : {}),
    parameters: parameters(r),
    ...(r.body ? { requestBody: requestBody(r) } : {}),
    responses: responses(r),
  };
}

const doc = {
  openapi: "3.0.3",
  info: {
    title: "Brand Compliance AI API",
    version: "1.0.0",
    description: "Generated from packages/contracts/src/routes by scripts/openapi.ts. Do not edit.",
  },
  paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
};
const text = JSON.stringify(doc, null, 2) + "\n";

if (process.argv.includes("--check")) {
  const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8").replace(/\r\n/g, "\n") : "";
  if (current !== text) {
    console.error("Out of date: packages/contracts/openapi.json (run pnpm gen)");
    process.exit(1);
  }
  console.log("openapi.json up to date");
} else {
  fs.writeFileSync(outFile, text);
  console.log(`Wrote openapi.json (${Object.keys(paths).length} paths)`);
}
