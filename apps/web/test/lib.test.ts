// Owner: Leader (Ownership.md). Shared UI helpers: approve readiness, the permission matrix as the UI
// uses it, and Singapore-time formatting. AC tests live with each module's real code.
import type { SessionUser, VersionDetailResponse } from "@bcai/contracts";
import { describe, expect, it } from "vitest";
import { age, bytes, endOfSgtDay, sgtDate, sgtDateTime, shortHash, startOfSgtDay, toDateInput } from "../src/lib/format";
import { can, hasRoleAnywhere } from "../src/lib/permissions";
import { approvalBlockers, latestResults, manualFindings, overrideTargets } from "../src/lib/review-rules";
import { summaryHtml } from "../src/modules/release/summary";

type Detail = Parameters<typeof approvalBlockers>[0];

function detail(over: Partial<{ [K in keyof Detail]: unknown }> = {}): Detail {
  return {
    version: { escalated: false },
    effectiveBands: { logo: "pass", brand: "pass", mas: "pass", overall: "pass" },
    results: [],
    findings: [],
    decisions: [],
    ...over,
  } as unknown as Detail;
}

const result = (id: string, checkType: string, createdAt: string) => ({ id, checkType, createdAt });
const finding = (id: string, resultId: string, kind = "manual_check", ruleCode = "NF-VI-12") => ({ id, resultId, kind, ruleCode, severity: "minor" });

describe("approve readiness", () => {
  it("is ready when every check passes and nothing is open", () => {
    expect(approvalBlockers(detail(), new Set())).toEqual([]);
  });

  it("lists a FAIL check, an unconfirmed N/A check and an escalation", () => {
    const d = detail({ version: { escalated: true }, effectiveBands: { logo: "fail", brand: "pass", mas: "na", overall: "fail" } });
    expect(approvalBlockers(d, new Set()).map((b) => b.kind)).toEqual(["fail", "na", "escalated"]);
  });

  it("drops the N/A blocker once N/A is confirmed for that check", () => {
    const d = detail({
      effectiveBands: { logo: "pass", brand: "pass", mas: "na", overall: "pass" },
      decisions: [{ kind: "confirm_na", checkType: "mas" }],
    });
    expect(approvalBlockers(d, new Set())).toEqual([]);
  });

  it("asks for each manual check of the newest results until it is ticked", () => {
    const d = detail({
      results: [result("r_old", "brand", "2026-12-01T00:00:00Z"), result("r_new", "brand", "2026-12-02T00:00:00Z")],
      findings: [finding("f_old", "r_old"), finding("f_new", "r_new")],
    });
    expect(latestResults(d as unknown as Pick<VersionDetailResponse, "results">).brand?.id).toBe("r_new");
    expect(manualFindings(d).map((m) => m.finding.id)).toEqual(["f_new"]);
    expect(approvalBlockers(d, new Set()).map((b) => b.kind)).toEqual(["manual"]);
    expect(approvalBlockers(d, new Set(["f_new"]))).toEqual([]);
  });

  it("moves an override only to a better band", () => {
    expect(overrideTargets("fail")).toEqual(["review", "pass"]);
    expect(overrideTargets("review")).toEqual(["pass"]);
    expect(overrideTargets("pass")).toEqual([]);
    expect(overrideTargets("na")).toEqual([]);
    expect(overrideTargets(null)).toEqual([]);
  });
});

describe("permission matrix in the UI", () => {
  const session = (campaignRoles: Record<string, string[]>, orgRole = "member") =>
    ({ user: { orgRole }, campaignRoles }) as unknown as SessionUser;

  it("lets a Checker decide only in campaigns where they hold the role", () => {
    const s = session({ cmp_a: ["checker"], cmp_b: ["maker"] });
    expect(can(s, "review.decide", "cmp_a")).toBe(true);
    expect(can(s, "review.decide", "cmp_b")).toBe(false);
    expect(can(s, "review.decide")).toBe(true);
  });

  it("gives an org admin organisation pages but no campaign decisions", () => {
    const s = session({}, "org_admin");
    expect(can(s, "rules.manage")).toBe(true);
    expect(can(s, "ops.view")).toBe(true);
    expect(can(s, "review.decide", "cmp_a")).toBe(false);
    expect(can(s, "release", "cmp_a")).toBe(false);
  });

  it("refuses everything without a session", () => {
    expect(can(null, "review.queue")).toBe(false);
    expect(hasRoleAnywhere(null, "checker")).toBe(false);
  });
});

describe("Singapore time and sizes", () => {
  it("shows UTC times in SGT, crossing midnight", () => {
    expect(sgtDateTime("2026-12-06T16:30:05Z")).toBe("2026-12-07 00:30:05 SGT");
    expect(sgtDateTime("2026-12-06T16:30:05Z", false)).toBe("2026-12-07 00:30 SGT");
    expect(sgtDate("2026-12-06T15:59:59Z")).toBe("2026-12-06 SGT");
    expect(sgtDate(null)).toBe("—");
    expect(toDateInput("2026-12-06T16:00:00Z")).toBe("2026-12-07");
  });

  it("turns an SGT calendar day into its UTC bounds", () => {
    expect(startOfSgtDay("2026-12-07")).toBe("2026-12-06T16:00:00Z");
    expect(endOfSgtDay("2026-12-07")).toBe("2026-12-07T15:59:59Z");
  });

  it("formats ages, sizes and hashes", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    expect(age("2026-12-07T11:59:50Z", now)).toBe("1m");
    expect(age("2026-12-07T09:00:00Z", now)).toBe("3h");
    expect(age("2026-12-05T12:00:00Z", now)).toBe("2d");
    expect(bytes(512)).toBe("512 B");
    expect(bytes(2048)).toBe("2.0 KB");
    expect(bytes(2_200_000)).toBe("2.1 MB");
    expect(shortHash("1031000000000000000000000000000000000000000000000000000000000001")).toBe("103100…0001");
  });
});

describe("release summary export", () => {
  it("escapes text from the manifest", () => {
    const html = summaryHtml({
      manifest: {
        displayId: "REL-009",
        campaignName: "<img src=x onerror=alert(1)>",
        assetDisplayId: "AS-1",
        versionNo: 1,
        assetName: 'Banner "A" & B',
        fileSha256: "ab".repeat(32),
        approvalDisplayId: "APR-1",
        approvingCheckerName: "Chi Nguyen",
        finalBands: { logo: "pass", brand: "pass", mas: "na", overall: "pass" },
        packsPerCheck: { logo: "P@1.0.0", brand: "P@1.0.0", mas: "P@1.0.0" },
        releasedByName: "An Pham",
        releasedAtSgt: "2026-12-07 17:03:49 SGT",
        releasedAtUtc: "2026-12-07T09:03:49Z",
      },
    } as never);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("Banner &quot;A&quot; &amp; B");
  });
});
