// Owner: Leader (Ownership.md). Access and response shape of the stored-file routes (ADR-067).
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import type { AppDeps, Bindings, Session } from "./env.js";
import { servedType, storedFileResponse } from "./stored-files.js";

function appFor(session: Session | null) {
  const deps: AppDeps = {
    version: "test",
    now: () => new Date("2026-12-22T09:00:00.000Z"),
    resolveSession: async () => session,
    probes: { database: async () => undefined, r2: async () => undefined, llmProvider: async () => ({}) },
    flags: { isEnabled: async () => true },
    logSink: () => undefined,
    newRequestId: () => "files-test-001",
  };
  const app = createApp(deps);
  return (path: string) => app.request(path, undefined, {} as Bindings);
}

const id = "01a29b79-d52e-7703-9648-447df80189aa";

describe("stored-file routes", () => {
  it("AC-RULE-04.3 refuses a guideline file to a user who is not an org admin", async () => {
    const response = await appFor({ userId: id, orgRole: "member" })(`/api/admin/guidelines/${id}/file`);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
  });

  it("AC-REVIEW-04.4 and AC-ASSET-03.4 refuse evidence and claim sources without a session", async () => {
    const request = appFor(null);
    expect((await request(`/api/decisions/${id}/evidence`)).status).toBe(403);
    expect((await request(`/api/versions/${id}/claims/${id}/source`)).status).toBe(403);
  });

  it("AC-REVIEW-04.4 serves a stored file as a sandboxed private download", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\n");
    const response = storedFileResponse({ body: new Response(bytes).body!, size: bytes.length, httpMetadata: { contentType: "text/html" } }, "Bank letter (1).pdf", "attachment");
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''Bank%20letter%20%281%29.pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("AC-REVIEW-04.4 never serves an unexpected type under its own name", () => {
    expect(servedType("page.html", "text/html")).toBe("application/octet-stream");
    expect(servedType("photo.JPG")).toBe("image/jpeg");
    expect(servedType("scan.png", "image/png")).toBe("image/png");
  });
});
