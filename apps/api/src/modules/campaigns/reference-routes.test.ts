import { expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps } from "../../env.js";

const deps: AppDeps = {
  version: "test", now: () => new Date(), newRequestId: () => "request-test", logSink: vi.fn(),
  resolveSession: async () => ({ userId: "member", orgRole: "member" }),
  flags: { isEnabled: async () => true },
  probes: { database: vi.fn(), r2: vi.fn(), llmProvider: vi.fn() },
};

it("FR-CAMP-04 gates the mounted mark upload route before opening a database connection", async () => {
  const app = createApp({ ...deps, flags: { isEnabled: async () => false } });
  const response = await app.request("/api/campaigns/019abcde-0000-7000-8000-000000000001/marks", { method: "POST" });
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ code: "NOT_FOUND", requestId: "request-test" });
});
