import { expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps } from "../../env.js";
import * as database from "../roles/database.js";

it("FR-NOTIF-01 serves inbox reads for the authenticated person through the Worker", async () => {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  const spy = vi.spyOn(database, "withModuleDb").mockImplementation(async (_, run) =>
    run({ query, transaction: vi.fn() }));
  const deps: AppDeps = {
    version: "test", probes: { database: vi.fn(), r2: vi.fn(), llmProvider: vi.fn() },
    now: () => new Date(), newRequestId: () => "request-id", logSink: () => {},
    resolveSession: async () => ({ userId: "member", orgRole: "member" as const }),
    flags: { isEnabled: async () => true },
  };
  try {
    const app = createApp(deps);
    const res = await app.request("/api/notifications");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [], unreadCount: 0 });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("WHERE user_id = $1"), ["member"]);
    const id = "019abcde-0000-7000-8000-000000000001";
    const read = await app.request(`/api/notifications/${id}/read`, { method: "POST" });
    expect(read.status).toBe(404);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("id = $1 AND user_id = $2"), [id, "member"]);
  } finally { spy.mockRestore(); }
});
