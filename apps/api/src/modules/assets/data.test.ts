import { expect, it } from "vitest";
import { serializeStoredFinding } from "./data.js";

it("AC-SCORE-04.1 fills missing region.label and null severity on stored finding rows", () => {
  const parsed = serializeStoredFinding(
    {
      id: "01950000-0000-7000-8000-000000000010",
      resultId: "01950000-0000-7000-8000-000000000011",
      kind: "violation",
      ruleId: null,
      quote: null,
      quoteVerified: false,
      evidence: "Foreign badge on page 1",
      page: 1,
      region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
      severity: null,
      confidence: 0.85,
    },
    null,
  );
  expect(parsed.region.label).toBe("Page 1");
  expect(parsed.severity).toBe("minor");
});
