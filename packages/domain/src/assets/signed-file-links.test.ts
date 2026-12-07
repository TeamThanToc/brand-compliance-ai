import { beforeAll, describe, expect, it } from "vitest";
import { signVersionFileLink, verifyVersionFileLink } from "./signed-file-links.js";

const signedAt = new Date("2026-12-07T10:00:00.000Z");
const makerId = "maker-1";
const versionId = "version-3";
let key: CryptoKey;

beforeAll(async () => {
  key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
});

describe("FR-ASSET-06 short-lived version file links", () => {
  it("AC-ASSET-06.1 accepts a link for its caller up to the five-minute deadline", async () => {
    const { token, expiresAt } = await signVersionFileLink(key, { userId: makerId, versionId, kind: "inline" }, signedAt);
    expect(expiresAt).toBe("2026-12-07T10:05:00.000Z");

    const beforeExpiry = new Date("2026-12-07T10:04:59.999Z");
    await expect(verifyVersionFileLink(key, token, makerId, beforeExpiry)).resolves.toEqual({ versionId, kind: "inline" });
    await expect(verifyVersionFileLink(key, token, makerId, new Date(expiresAt))).resolves.toBeNull();
  });

  it("AC-ASSET-06.1 rejects another user and rejects a modified signature", async () => {
    const { token } = await signVersionFileLink(key, { userId: makerId, versionId, kind: "attachment" }, signedAt);
    await expect(verifyVersionFileLink(key, token, makerId, signedAt)).resolves.toEqual({ versionId, kind: "attachment" });
    await expect(verifyVersionFileLink(key, token, "maker-2", signedAt)).resolves.toBeNull();

    const replacement = token.at(-2) === "A" ? "B" : "A";
    const modified = token.slice(0, -2) + replacement + token.slice(-1);
    await expect(verifyVersionFileLink(key, modified, makerId, signedAt)).resolves.toBeNull();
  });
});
