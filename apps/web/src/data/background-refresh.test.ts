import { describe, expect, it } from "vitest";
import { backgroundRefresh } from "./background-refresh";

describe("NFR-PERF-05 counts and notifications refresh without tight polling (DevOps-SRE.md)", () => {
  it("asks once a minute, less often while the server is failing, and at once when the person comes back", () => {
    expect(backgroundRefresh.refetchInterval({ state: { status: "success" } })).toBe(60_000);
    expect(backgroundRefresh.refetchInterval({ state: { status: "error" } })).toBe(120_000);
    expect(backgroundRefresh.refetchOnWindowFocus).toBe(true);
  });
});
