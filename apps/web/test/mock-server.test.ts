// Owner: Leader (Ownership.md). The prototype's fake server keeps the rules the UI is demoed with
// (QA-Testing.md §4.1 workflow cases). It is not the product: AC tests live with each module's real code.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetForTest } from "../src/data/mock/db";
import { demo, mockClient } from "../src/data/mock";
import { isApiError } from "../src/data/errors";

let seq = 0;
const key = () => `test-${++seq}`;

async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (isApiError(e)) return e;
    throw e;
  }
  throw new Error("expected the request to fail");
}

beforeAll(() => {
  // Only Date is faked: fixture campaigns, deadlines and marks are read against a fixed day.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T09:00:00Z"));
});
afterAll(() => vi.useRealTimers());
beforeEach(() => resetForTest());

describe("fake server: review decisions", () => {
  it("refuses a person who prepared the version (separation of duties) and records the denial", async () => {
    await demo.signInAs("usr_dung");
    const e = await errorOf(
      mockClient.submitDecision("ver_as104_v1", { kind: "approve", expectedStatus: "in_review", idempotencyKey: key(), tickedManualFindingIds: [] }),
    );
    expect(e.code).toBe("SEPARATION_OF_DUTIES");

    // Denied rows are shown to campaign Admins only (SRS.md §2.2).
    expect((await mockClient.listVersionHistory("ver_as104_v1")).some((h) => h.outcome === "denied")).toBe(false);
    await demo.signInAs("usr_an");
    const history = await mockClient.listVersionHistory("ver_as104_v1");
    expect(history.some((h) => h.outcome === "denied" && h.actorId === "usr_dung")).toBe(true);
  });

  it("keeps the preparer's own versions out of their review queue", async () => {
    await demo.signInAs("usr_dung");
    const queue = await mockClient.listReviewQueue({});
    expect(queue.map((i) => i.versionId)).not.toContain("ver_as104_v1");
    await demo.signInAs("usr_chi");
    expect((await mockClient.listReviewQueue({})).map((i) => i.versionId)).toContain("ver_as104_v1");
  });

  it("blocks Approve until an N/A check is confirmed, then approves", async () => {
    await demo.signInAs("usr_chi");
    const approve = () =>
      mockClient.submitDecision("ver_as104_v1", { kind: "approve", expectedStatus: "in_review", idempotencyKey: key(), tickedManualFindingIds: [] });

    const e = await errorOf(approve());
    expect(e.code).toBe("VALIDATION_FAILED");

    await mockClient.submitDecision("ver_as104_v1", { kind: "confirm_na", checkType: "mas", expectedStatus: "in_review", idempotencyKey: key() });
    await approve();
    const detail = await mockClient.getVersionDetail("ver_as104_v1");
    expect(detail.version.status).toBe("approved");
  });

  it("refuses an override reason shorter than 20 characters", async () => {
    await demo.signInAs("usr_chi");
    const e = await errorOf(
      mockClient.submitDecision("ver_as104_v1", {
        kind: "override",
        checkType: "brand",
        toBand: "pass",
        comment: "too short",
        evidenceFileName: "proof.png",
        expectedStatus: "in_review",
        idempotencyKey: key(),
      }),
    );
    expect(e.code).toBe("VALIDATION_FAILED");
  });

  it("records one decision when the same request is sent twice", async () => {
    await demo.signInAs("usr_chi");
    const input = { kind: "confirm_na" as const, checkType: "mas" as const, expectedStatus: "in_review" as const, idempotencyKey: key() };
    const first = await mockClient.submitDecision("ver_as104_v1", input);
    const second = await mockClient.submitDecision("ver_as104_v1", input);
    expect(second.id).toBe(first.id);
    const detail = await mockClient.getVersionDetail("ver_as104_v1");
    expect(detail.decisions.filter((d) => d.kind === "confirm_na")).toHaveLength(1);
  });

  it("refuses a decision made on an outdated status", async () => {
    await demo.signInAs("usr_chi");
    const e = await errorOf(
      mockClient.submitDecision("ver_as104_v1", { kind: "reject", comment: "Not on brand, see footer.", expectedStatus: "approved", idempotencyKey: key() }),
    );
    expect(e.code).toBe("STALE_VERSION");
  });
});

describe("fake server: release gates", () => {
  it("blocks a superseded version (gate 2) and releases nothing", async () => {
    await demo.signInAs("usr_an");
    const e = await errorOf(mockClient.releaseVersion("ver_as101_v2", key()));
    expect(e.code).toBe("GATE_BLOCKED");
    const detail = await mockClient.getVersionDetail("ver_as101_v2");
    expect(detail.version.status).toBe("approved");
  });

  it("blocks a file whose stored checksum differs (gate 3)", async () => {
    await demo.signInAs("usr_an");
    const candidates = await mockClient.listReleaseCandidates();
    const c = candidates.find((x) => x.versionId === "ver_as119_v1")!;
    expect(c.canRelease).toBe(false);
    expect(c.gates.find((g) => g.gate === 3)?.passed).toBe(false);
    expect((await errorOf(mockClient.releaseVersion("ver_as119_v1", key()))).code).toBe("GATE_BLOCKED");
  });

  it("releases an approved version whose gates all pass, once", async () => {
    await demo.signInAs("usr_linh");
    await mockClient.submitDecision("ver_as103_v1", { kind: "approve", expectedStatus: "in_review", idempotencyKey: key(), tickedManualFindingIds: [] });

    await demo.signInAs("usr_an");
    const k = key();
    const rel = await mockClient.releaseVersion("ver_as103_v1", k);
    const again = await mockClient.releaseVersion("ver_as103_v1", k);
    expect(again.id).toBe(rel.id);
    expect(rel.manifest.fileSha256).toBe((await mockClient.getVersionDetail("ver_as103_v1")).version.sha256);
    expect((await mockClient.getVersionDetail("ver_as103_v1")).version.status).toBe("released");
  });

  it("refuses release to a person without the Admin role", async () => {
    await demo.signInAs("usr_chi");
    expect((await errorOf(mockClient.releaseVersion("ver_as117_v1", key()))).code).toBe("FORBIDDEN");
  });
});
