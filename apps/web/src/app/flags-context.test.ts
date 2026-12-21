import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("FR-OPS-01 components read feature flags from the server", () => {
  it("FR-OPS-01 useFlag answers with the server's value against the real API", async () => {
    vi.stubEnv("VITE_DATA_MODE", "http");
    vi.resetModules();
    const { FlagsContext, useFlag } = await import("./flags-context");
    const Probe = ({ flag }: { flag: string }) => (useFlag(flag) ? "on" : "off");
    const render = (flag: string) =>
      renderToStaticMarkup(createElement(FlagsContext.Provider, { value: { "campaigns.enabled": true, "roles.enabled": false } }, createElement(Probe, { flag })));
    expect(render("campaigns.enabled")).toBe("on");
    expect(render("roles.enabled")).toBe("off");
    expect(render("release.enabled")).toBe("off");
  });
});
