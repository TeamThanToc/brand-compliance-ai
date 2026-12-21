// Owner: M6 (Ownership.md). FR-RULE-06: revoking a pack needs a reason and nothing more
// (Access_and_Rules.md; SRS P-07 sets no length for it). The prototype's fake server must answer as the
// API does (apps/api/src/modules/rules/packs.ts revokePack), so the demo and production agree (bug report item 27).
import { beforeEach, describe, expect, it } from "vitest";
import { resetForTest } from "../../data/mock/db";
import { demo, mockClient } from "../../data/mock";

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
  throw new Error("expected the request to be refused");
}

describe("FR-RULE-06 revoke reason in the prototype matches the API", () => {
  beforeEach(async () => {
    resetForTest();
    await demo.signInAs("usr_olivia");
  });

  it("FR-RULE-06 accepts a short reason, as the API does", async () => {
    const pack = await mockClient.revokeRulePack("pck_dig_100", "Typo");
    expect(pack.status).toBe("revoked");
    expect(pack.revokedReason).toBe("Typo");
  });

  it("FR-RULE-06 refuses a blank reason with VALIDATION_FAILED", async () => {
    expect(await refusal(mockClient.revokeRulePack("pck_dig_100", "   "))).toBe("VALIDATION_FAILED");
  });
});
