import { expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps } from "../../env.js";

const deps: AppDeps = {
  version: "test", now: () => new Date(), newRequestId: () => "request-test", logSink: vi.fn(),
  resolveSession: async () => ({ userId: "member", orgRole: "member" }),
  flags: { isEnabled: async () => true },
  probes: { database: vi.fn(), r2: vi.fn(), llmProvider: vi.fn() },
};

it("AC-CAMP-01.2 rejects campaign creation by a member through the mounted Worker route", async () => {
  const response = await createApp(deps).request("/api/campaigns", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Winter campaign", ownerId: "member", endsAt: "2027-03-01T00:00:00Z" }),
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "FORBIDDEN", requestId: "request-test" });
});
