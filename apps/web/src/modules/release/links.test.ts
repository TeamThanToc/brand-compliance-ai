// Owner: M4 (Ownership.md). The way back to a release and the packs a version was scored with, in the
// prototype's fake server, matching the API (bug report items 2 and 12; UX-UI.md SCR-10, SCR-15).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetForTest } from "../../data/mock/db";
import { demo, mockClient } from "../../data/mock";
import { releaseHttp } from "./api";

describe("release links in the prototype", () => {
  beforeEach(() => resetForTest());

  it("FR-REL-04 the Released list shows a campaign admin the release, and a maker nothing", async () => {
    await demo.signInAs("usr_an");
    const rows = await mockClient.listReleases();
    expect(rows).toEqual([expect.objectContaining({ id: "rel_001", displayId: "REL-001", versionId: "ver_as101_v3", assetDisplayId: "AS-101", versionNo: 3 })]);
    await demo.signInAs("usr_mai");
    expect(await mockClient.listReleases()).toEqual([]);
  });

  it("FR-REL-04 a released version's detail gives its release", async () => {
    await demo.signInAs("usr_an");
    expect((await mockClient.getVersionDetail("ver_as101_v3")).releaseId).toBe("rel_001");
    expect((await mockClient.getVersionDetail("ver_as116_v1")).releaseId).toBeNull();
  });

  it("FR-SCORE-06 a version scored with a revoked pack names it by code and version", async () => {
    await demo.signInAs("usr_mai");
    const detail = await mockClient.getVersionDetail("ver_as116_v1");
    expect(detail.packs).toEqual([{ id: "pck_prt_100", code: "NF-PACK-SG-PRINT", version: "1.0.0", status: "revoked" }]);
  });

  it("FR-REL-04 the release client calls listReleases on its contract path", async () => {
    const seen: string[] = [];
    vi.stubGlobal("location", { origin: "https://app.example.com" });
    vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => {
      seen.push(`${init.method ?? "GET"} ${url.pathname}`);
      return new Response("[]", { status: 200 });
    }));
    try {
      await releaseHttp.listReleases();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(seen).toEqual(["GET /api/releases"]);
  });
});
