import { describe, expect, it } from "vitest";
import { summarizeVersionOrder } from "./version-order.js";

describe("FR-ASSET-08 latest and superseded versions", () => {
  it("AC-ASSET-08.2 returns every version newest first and restores the approval after its successor is discarded", () => {
    const approved = { versionNo: 2, status: "approved" } as const;
    const discarded = { versionNo: 3, status: "discarded" } as const;
    const draft = { versionNo: 4, status: "draft" } as const;

    expect(summarizeVersionOrder([approved, draft, discarded])).toEqual([
      { version: draft, isLatest: true, isSuperseded: false },
      { version: discarded, isLatest: false, isSuperseded: false },
      { version: approved, isLatest: false, isSuperseded: true },
    ]);

    const discardedSuccessor = { ...draft, status: "discarded" } as const;
    expect(summarizeVersionOrder([approved, discardedSuccessor, discarded])).toEqual([
      { version: discardedSuccessor, isLatest: false, isSuperseded: false },
      { version: discarded, isLatest: false, isSuperseded: false },
      { version: approved, isLatest: true, isSuperseded: false },
    ]);
  });
});
