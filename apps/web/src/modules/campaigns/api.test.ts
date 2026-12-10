import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

// Dynamic import after vi.resetModules() can exceed 5s under parallel full-workspace test load.
it("sends the reference image and permission metadata through the shared client", { timeout: 15_000 }, async () => {
  vi.stubEnv("VITE_DATA_MODE", "http");
  vi.stubGlobal("location", { origin: "https://example.com" });
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "mark" }));
  vi.stubGlobal("fetch", fetcher);
  const { api } = await import("../../data/client");
  const file = new File(["image bytes"], "logo.png", { type: "image/png" });
  const input = {
    label: "Partner", ownerName: "Partner", permissionRef: "P-01", channels: ["web" as const],
    validFrom: "2026-01-01T00:00:00Z", validUntil: "2026-12-31T00:00:00Z",
    sha256: "1".repeat(64), fileName: file.name, mime: "image/png" as const, file,
  };
  await api.createAllowedMark("campaign", input);
  const [url, options] = fetcher.mock.calls[0]!;
  expect(String(url)).toBe("https://example.com/api/campaigns/campaign/marks");
  const form = options!.body as FormData;
  expect(await (form.get("file") as File).text()).toBe("image bytes");
  const { file: _, fileName, mime, ...metadata } = input;
  expect(JSON.parse(String(form.get("meta")))).toEqual(metadata);
});
