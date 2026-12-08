import { describe, expect, it } from "vitest";
import { planDecision, type ReviewFacts } from "./decisions.js";

const check = (band: "pass" | "review" | "fail" | "na") => ({ band, manualIds: [] });
const facts: ReviewFacts = {
  status: "in_review",
  escalated: false,
  checks: { logo: check("pass"), brand: check("review"), mas: check("pass") },
  decisions: [],
};

describe("review decision rules", () => {

  it("AC-REVIEW-03.2 names an unconfirmed N/A and an unticked manual finding", () => {
    const state = {
      ...facts,
      checks: { ...facts.checks, brand: { ...check("review"), manualIds: ["manual-1"] }, mas: check("na") },
    };
    expect(planDecision(state, { kind: "approve", expectedStatus: "in_review" })).toMatchObject({
      error: "VALIDATION_FAILED",
      message: expect.stringMatching(/mas.*manual-1/i),
    });
  });

  it("AC-REVIEW-07.1 accepts N/A confirmation and clears that check's approval blocker", () => {
    const state = { ...facts, checks: { ...facts.checks, mas: check("na") } };
    expect(planDecision(state, { kind: "confirm_na", expectedStatus: "in_review", checkType: "mas" }))
      .toMatchObject({ checkType: "mas", fromBand: "na", toBand: "na" });
    const confirmed: ReviewFacts = { ...state, decisions: [{ kind: "confirm_na", checkType: "mas" }] };
    expect(planDecision(confirmed, { kind: "approve", expectedStatus: "in_review" }))
      .toMatchObject({ status: "approved" });
  });

  it("AC-REVIEW-08.2 refuses an approval submitted against a status that has changed", () => {
    expect(planDecision({ ...facts, status: "rejected" }, { kind: "approve", expectedStatus: "in_review" }))
      .toMatchObject({ error: "STALE_VERSION" });
  });
});
