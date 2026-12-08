// Owner: M4 (Ownership.md). The history client calls the routes of the contract (FR-HIST-02, FR-HIST-03).
import { historyRoutes } from "@bcai/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../../data/errors";
import { historyHttp } from "./api";

const calls: { method: string; url: URL }[] = [];

beforeEach(() => {
  vi.stubGlobal("location", { origin: "https://app.example.com" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL, init: RequestInit) => {
      calls.push({ method: init.method ?? "GET", url });
      if (url.pathname.includes("forbidden"))
        return new Response(JSON.stringify({ code: "FORBIDDEN", message: "No.", requestId: "req-1" }), { status: 403 });
      return new Response(JSON.stringify(url.pathname.endsWith("/history") ? [] : { items: [], total: 0, page: 1, pageSize: 25 }), { status: 200 });
    }),
  );
});

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});

const pathOf = (operationId: string, params: Record<string, string>) =>
  historyRoutes.find((r) => r.operationId === operationId)!.path.replace(/:(\w+)/g, (_, k: string) => params[k]!);

describe("history client", () => {
  it("calls GET on the version history route of the contract", async () => {
    await historyHttp.listVersionHistory("ver-1");
    expect(calls).toEqual([{ method: "GET", url: new URL(pathOf("listVersionHistory", { versionId: "ver-1" }), "https://app.example.com") }]);
  });

  it("sends the activity filters as the query and leaves out empty ones", async () => {
    await historyHttp.listCampaignActivity("cmp-1", { outcome: "denied", action: "", page: 2, pageSize: 25, from: undefined });
    const { url } = calls[0]!;
    expect(url.pathname).toBe(pathOf("listCampaignActivity", { campaignId: "cmp-1" }));
    expect(Object.fromEntries(url.searchParams)).toEqual({ outcome: "denied", page: "2", pageSize: "25" });
  });

  it("turns the error shape into ApiRequestError", async () => {
    await expect(historyHttp.listCampaignActivity("forbidden")).rejects.toMatchObject({ code: "FORBIDDEN", requestId: "req-1" });
    await expect(historyHttp.listCampaignActivity("forbidden")).rejects.toBeInstanceOf(ApiRequestError);
  });
});
