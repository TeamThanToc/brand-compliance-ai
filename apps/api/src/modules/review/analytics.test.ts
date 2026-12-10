import { expect, it } from "vitest";
import { summarizeOverrideRate, type ReviewedCheck } from "./analytics.js";

it("AC-REVIEW-09.1 reports three overridden checks out of ten as 30 percent", () => {
  const reviewed: ReviewedCheck[] = Array.from({ length: 10 }, (_, index) => ({
    resultId: `result-${index}`,
    checkType: "logo",
    promptVersion: "p2",
    packCode: "SG-SOCIAL",
    packVersion: "1.0.0",
    override: index < 3 ? { decisionId: `decision-${index}`, displayId: `DEC-${index + 1}`, versionId: `version-${index}`, displayRef: `AS-${101 + index} v1` } : null,
    ruleCode: index < 3 ? "NF-LG-09" : null,
    ruleTitle: index < 3 ? "Foreign logo authorization" : null,
  }));
  const result = summarizeOverrideRate([...reviewed, reviewed[0]!]);
  expect(result.rows).toEqual([{
    checkType: "logo",
    promptVersion: "p2",
    packCode: "SG-SOCIAL",
    packVersion: "1.0.0",
    reviewedCount: 10,
    overrideCount: 3,
    overrideRatePercent: 30,
  }]);
  expect(result.topRules[0]).toMatchObject({ ruleCode: "NF-LG-09", overrideCount: 3 });
  expect(result.topRules[0]?.decisionRefs).toHaveLength(3);
});
