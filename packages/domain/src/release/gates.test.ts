// Owner: M4 (Ownership.md). Unit tests of the release gates (FR-REL-02, FR-REL-03).
import { describe, expect, it } from "vitest";
import { evaluateReleaseGates, latestVersionNo, refusalOf, sgtDay, type ReleaseFacts } from "./gates.js";

const HASH = "d".repeat(64);
const NOW = new Date("2026-12-07T04:00:00.000Z");

/** v3, approved, latest, every gate passing; released by An, a third person who is Admin. */
function passing(): ReleaseFacts {
  return {
    version: { status: "approved", versionNo: 3, sha256: HASH, preparedBy: "usr-mai" },
    latestVersionNo: 3,
    storedSha256: HASH,
    campaign: { status: "active", endsAt: "2026-12-31T15:59:59.000Z" },
    packs: [{ ref: "NF-PACK-SG-PRINT@1.0.0", status: "published" }],
    marks: [{ label: "Partner bank logo", validFrom: "2026-01-01T00:00:00.000Z", validUntil: "2027-01-01T00:00:00.000Z" }],
    approverId: "usr-dung",
    releaser: { userId: "usr-an", isCampaignAdmin: true },
  };
}

/** One change per gate that makes only that gate fail. */
const breakGate: Record<number, (f: ReleaseFacts) => void> = {
  1: (f) => void (f.version.status = "in_review"),
  2: (f) => void (f.latestVersionNo = 4),
  3: (f) => void (f.storedSha256 = "e".repeat(64)),
  4: (f) => void (f.campaign.endsAt = "2026-11-30T15:59:59.000Z"),
  5: (f) => void (f.packs = [...f.packs, { ref: "NF-PACK-SG-DIGITAL@1.0.0", status: "revoked" }]),
  6: (f) => void (f.marks = [{ label: "Partner bank logo", validFrom: "2026-01-01T00:00:00.000Z", validUntil: "2026-12-01T00:00:00.000Z" }]),
  7: (f) => void (f.releaser.userId = "usr-dung"),
};

const failing = (f: ReleaseFacts) => evaluateReleaseGates(f, NOW).filter((g) => !g.passed);

describe("FR-REL-02 release gates", () => {
  it("passes all seven gates for an approved latest version released by a third Admin", () => {
    const gates = evaluateReleaseGates(passing(), NOW);
    expect(gates.map((g) => [g.gate, g.name, g.passed, g.failureMessage])).toEqual([
      [1, "Approved", true, null],
      [2, "Latest", true, null],
      [3, "Hash", true, null],
      [4, "Active", true, null],
      [5, "Pack", true, null],
      [6, "Marks", true, null],
      [7, "Separation", true, null],
    ]);
    expect(refusalOf(gates)).toBeNull();
  });

  for (const gate of [1, 2, 3, 4, 5, 6, 7]) {
    it(`AC-REL-02.3 reports exactly gate ${gate} when only gate ${gate} fails, and refuses the release`, () => {
      const f = passing();
      breakGate[gate]!(f);
      const bad = failing(f);
      expect(bad.map((g) => g.gate)).toEqual([gate]);
      expect(bad[0]!.failureMessage).toBeTruthy();
      expect(refusalOf(evaluateReleaseGates(f, NOW))).toMatchObject({ failingGates: [gate] });
    });
  }

  it("AC-REL-02.3 evaluates every gate instead of stopping at the first failure", () => {
    const f = passing();
    for (const g of [2, 4, 7]) breakGate[g]!(f);
    expect(failing(f).map((g) => g.gate)).toEqual([2, 4, 7]);
  });

  it("explains each failure in plain words with Singapore dates", () => {
    const f = passing();
    for (const g of [2, 4, 5, 6]) breakGate[g]!(f);
    expect(failing(f).map((g) => g.failureMessage)).toEqual([
      "v4 exists; only the latest version can be released.",
      "Campaign ended on 30 Nov 2026 (Singapore time).",
      "Rule pack NF-PACK-SG-DIGITAL@1.0.0 was revoked after scoring.",
      "Allowed mark 'Partner bank logo' expired on 1 Dec 2026.",
    ]);
  });

  it("blocks on gate 3 when R2's checksum differs from the recorded hash or cannot be read", () => {
    const f = passing();
    f.storedSha256 = "0".repeat(64);
    expect(failing(f).map((g) => [g.gate, g.failureMessage])).toEqual([[3, "Stored file checksum does not match the upload hash."]]);
    f.storedSha256 = null;
    expect(failing(f).map((g) => [g.gate, g.failureMessage])).toEqual([[3, "Stored file checksum could not be read."]]);
  });

  it("AC-REL-03.2 gate 4 names the real cause: a locked campaign is not said to have ended", () => {
    const f = passing();
    f.campaign.status = "locked";
    expect(failing(f).map((g) => g.failureMessage)).toEqual(["Campaign is locked; only an active campaign can release."]);
    f.campaign.endsAt = "2026-11-30T15:59:59.000Z";
    expect(failing(f).map((g) => g.failureMessage)).toEqual(["Campaign is locked; only an active campaign can release. It ended on 30 Nov 2026 (Singapore time)."]);
  });

  it("fails gate 4 for a campaign that is locked or archived even before its end date", () => {
    for (const status of ["locked", "archived"] as const) {
      const f = passing();
      f.campaign.status = status;
      expect(failing(f).map((g) => g.gate)).toEqual([4]);
    }
  });

  it("fails gate 6 for a mark that is not valid yet", () => {
    const f = passing();
    f.marks = [{ label: "Future mark", validFrom: "2027-01-01T00:00:00.000Z", validUntil: "2028-01-01T00:00:00.000Z" }];
    expect(failing(f).map((g) => g.gate)).toEqual([6]);
  });
});

describe("FR-REL-03 refused releases", () => {
  it("refuses the approving Checker who also holds Admin with SEPARATION_OF_DUTIES on gate 7", () => {
    const f = passing();
    f.releaser = { userId: "usr-dung", isCampaignAdmin: true };
    expect(refusalOf(evaluateReleaseGates(f, NOW))).toEqual({
      code: "SEPARATION_OF_DUTIES",
      outcome: "denied",
      failingGates: [7],
      reason: "Gate 7: Separation of duties: you prepared or approved this version.",
    });
  });

  it("refuses the preparer and a releaser who is not a campaign Admin on gate 7", () => {
    const preparer = passing();
    preparer.releaser.userId = "usr-mai";
    const notAdmin = passing();
    notAdmin.releaser.isCampaignAdmin = false;
    for (const f of [preparer, notAdmin]) expect(failing(f).map((g) => g.gate)).toEqual([7]);
  });

  it("answers GATE_BLOCKED with every failing gate in the reason when separation holds", () => {
    const f = passing();
    breakGate[2]!(f);
    breakGate[3]!(f);
    expect(refusalOf(evaluateReleaseGates(f, NOW))).toEqual({
      code: "GATE_BLOCKED",
      outcome: "blocked",
      failingGates: [2, 3],
      reason: "Gate 2: v4 exists; only the latest version can be released. Gate 3: Stored file checksum does not match the upload hash.",
    });
  });
});

describe("helpers", () => {
  it("takes the highest version that is not discarded as the latest (ADR-043)", () => {
    expect(latestVersionNo([{ versionNo: 2, status: "approved" }, { versionNo: 3, status: "discarded" }])).toBe(2);
    expect(latestVersionNo([{ versionNo: 2, status: "approved" }, { versionNo: 3, status: "draft" }])).toBe(3);
    expect(latestVersionNo([])).toBeNull();
  });

  it("gives the calendar day in Singapore", () => {
    expect(sgtDay("2026-11-30T15:59:59.000Z")).toBe("30 Nov 2026");
    expect(sgtDay("2026-11-30T16:00:00.000Z")).toBe("1 Dec 2026");
  });
});
