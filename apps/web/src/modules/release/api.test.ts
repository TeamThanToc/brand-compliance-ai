// Owner: M4 (Ownership.md). The release client calls the routes of the contract (FR-REL-01 … 05).
import { releaseRoutes } from "@bcai/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseHttp } from "./api";

const calls: { method: string; url: URL; headers: Record<string, string> }[] = [];

beforeEach(() => {
  vi.stubGlobal("location", { origin: "https://app.example.com" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL, init: RequestInit) => {
      calls.push({ method: init.method ?? "GET", url, headers: init.headers as Record<string, string> });
      if (url.pathname.includes("blocked"))
        return new Response(JSON.stringify({ code: "GATE_BLOCKED", message: "v3 exists; only the latest version can be released.", requestId: "req-1" }), { status: 409 });
      return new Response(JSON.stringify(url.pathname.endsWith("candidates") ? [] : { id: "rel-1" }), { status: 200 });
    }),
  );
});

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});

const route = (operationId: string) => releaseRoutes.find((r) => r.operationId === operationId)!;
const pathOf = (operationId: string, params: Record<string, string> = {}) => route(operationId).path.replace(/:(\w+)/g, (_, k: string) => params[k]!);

describe("release client", () => {
  it("calls the release list, release and detail routes of the contract", async () => {
    await releaseHttp.listReleaseCandidates();
    await releaseHttp.releaseVersion("ver-1", "key-1");
    await releaseHttp.getReleaseDetail("rel-1");
    expect(calls.map((c) => [c.method, c.url.pathname])).toEqual([
      [route("listReleaseCandidates").method, pathOf("listReleaseCandidates")],
      [route("releaseVersion").method, pathOf("releaseVersion", { versionId: "ver-1" })],
      [route("getReleaseDetail").method, pathOf("getReleaseDetail", { releaseId: "rel-1" })],
    ]);
  });

  it("sends the idempotency key with a release", async () => {
    await releaseHttp.releaseVersion("ver-1", "key-42");
    expect(calls[0]!.headers["Idempotency-Key"]).toBe("key-42");
  });

  it("turns a blocked release into an error carrying the gate message", async () => {
    await expect(releaseHttp.releaseVersion("blocked", "k")).rejects.toMatchObject({ code: "GATE_BLOCKED", message: "v3 exists; only the latest version can be released." });
  });
});
