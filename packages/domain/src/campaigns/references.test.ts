import { expect, it } from "vitest";
import type { AllowedMark } from "@bcai/contracts";
import { canMapPack, filterActiveMarks } from "./references.js";

it("AC-CAMP-03.1 refuses draft and revoked packs, and checks market and channel", () => {
  const pack = { status: "published", market: "SG", channels: ["web"] } as const;
  expect(canMapPack(pack, "SG", "web")).toBe(true);
  expect(canMapPack({ ...pack, status: "draft" }, "SG", "web")).toBe(false);
  expect(canMapPack({ ...pack, status: "revoked" }, "SG", "web")).toBe(false);
  expect(canMapPack({ ...pack, market: "US" }, "SG", "web")).toBe(false);
  expect(canMapPack(pack, "SG", "print")).toBe(false);
});

it("AC-CAMP-04.1 excludes expired marks and marks for a different channel", () => {
  const marks: Pick<AllowedMark, "id" | "channels" | "validFrom" | "validUntil">[] = [
    { id: "expired", channels: ["web"], validFrom: "2026-11-01T00:00:00Z", validUntil: "2026-12-01T00:00:00Z" },
    { id: "current", channels: ["web"], validFrom: "2026-12-01T00:00:00Z", validUntil: "2026-12-31T23:59:59+08:00" },
    { id: "print", channels: ["print"], validFrom: "2026-12-01T00:00:00Z", validUntil: "2026-12-31T23:59:59+08:00" },
    { id: "future", channels: ["web"], validFrom: "2027-01-01T00:00:00Z", validUntil: "2027-03-01T00:00:00Z" },
  ];
  expect(filterActiveMarks(marks, "web", "2026-12-07T20:00:00+08:00").map((m) => m.id)).toEqual(["current"]);
});
