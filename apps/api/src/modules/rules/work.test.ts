import { expect, it } from "vitest";
import { guidelineRetry, readGuidelineWork } from "./work.js";

it("AC-RULE-03.1 validates work IDs and retries model failures with a bounded delay", () => {
  const guidelineId = "0194896d-c7d3-7000-8000-012345678900";
  expect(readGuidelineWork({ kind: "rule-extract", guidelineId })).toEqual({ kind: "rule-extract", guidelineId });
  expect(readGuidelineWork({ kind: "rule-extract", guidelineId: "../other" })).toBeUndefined();
  expect(readGuidelineWork({ kind: "score", versionId: guidelineId })).toBeUndefined();
  expect(guidelineRetry({ transient: true, retryAfterMs: 22000 }, 1)).toBe(22);
  expect(guidelineRetry({ transient: true }, 2)).toBe(40);
  expect(guidelineRetry({ transient: true }, 3)).toBeNull();
  expect(guidelineRetry({ transient: false }, 1)).toBeNull();
});
