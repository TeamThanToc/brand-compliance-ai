import { describe, expect, it } from "vitest";
import { resolveFlag } from "./flags";

describe("runtime feature flags", () => {
  it("FR-OPS-01 resolves flags from server flags in http mode, defaulting missing flags to off", () => {
    const serverFlags = { "auth.enabled": true, "scoring.enabled": false };
    expect(resolveFlag(undefined, { mock: false, serverFlags })).toBe(true);
    expect(resolveFlag("auth.enabled", { mock: false, serverFlags })).toBe(true);
    expect(resolveFlag("scoring.enabled", { mock: false, serverFlags })).toBe(false);
    expect(resolveFlag("release.enabled", { mock: false, serverFlags })).toBe(false);
  });

  it("FR-OPS-01 enables every flag in mock mode unless turned off via VITE_FLAGS_OFF", () => {
    expect(resolveFlag("scoring.enabled", { mock: true })).toBe(true);
    expect(resolveFlag("scoring.enabled", { mock: true, off: new Set(["scoring.enabled"]) })).toBe(false);
    expect(resolveFlag("auth.enabled", { mock: false, on: new Set(["auth.enabled"]), off: new Set(["auth.enabled"]), serverFlags: { "auth.enabled": true } })).toBe(false);
  });
});
