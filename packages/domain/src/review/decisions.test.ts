import { describe, expect, it } from "vitest";
import { planDecision, type ReviewFacts } from "./decisions.js";

const check = (band: "pass" | "review" | "fail" | "na") => ({ band, manualIds: [], locked: false });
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
    expect(planDecision(state, { kind: "approve", expectedStatus: "in_review" }, false)).toMatchObject({
      error: "VALIDATION_FAILED",
      message: expect.stringMatching(/mas.*manual-1/i),
    });
  });

  it("AC-REVIEW-04.2 refuses to override a verified major or blocking finding on a locked rule", () => {
    const state = { ...facts, checks: { ...facts.checks, logo: { ...check("fail"), locked: true } } };
    const input = { kind: "override", expectedStatus: "in_review", checkType: "logo", toBand: "pass", comment: "Valid evidence explaining the mark." } as const;
    expect(planDecision(state, input, true)).toMatchObject({ error: "NOT_OVERRIDABLE" });
  });

  it("AC-REVIEW-04.3 requires evidence and a 20-character override reason", () => {
    const input = { kind: "override", expectedStatus: "in_review", checkType: "brand", toBand: "pass" } as const;
    expect(planDecision(facts, { ...input, comment: "Short text" }, true)).toMatchObject({ error: "VALIDATION_FAILED" });
    expect(planDecision(facts, { ...input, comment: "Full explanation for this override." }, false)).toMatchObject({ error: "VALIDATION_FAILED" });
  });

  it("AC-REVIEW-05.2 rejects a blank rejection comment", () => {
    expect(planDecision(facts, { kind: "reject", expectedStatus: "in_review", comment: "  " }, false))
      .toMatchObject({ error: "VALIDATION_FAILED" });
  });

  it("AC-REVIEW-06.2 blocks only approval while the escalation is open", () => {
    const state = { ...facts, escalated: true };
    expect(planDecision(state, { kind: "approve", expectedStatus: "in_review" }, false))
      .toMatchObject({ error: "VALIDATION_FAILED" });
    expect(planDecision(state, { kind: "resolve_escalation", expectedStatus: "in_review", comment: "Evidence reviewed." }, false))
      .toMatchObject({ escalated: false });
    expect(planDecision(state, { kind: "reject", expectedStatus: "in_review", comment: "Update the artwork." }, false))
      .toMatchObject({ status: "rejected", escalated: false });
  });

  it("AC-REVIEW-07.1 accepts N/A confirmation and clears that check's approval blocker", () => {
    const state = { ...facts, checks: { ...facts.checks, mas: check("na") } };
    expect(planDecision(state, { kind: "confirm_na", expectedStatus: "in_review", checkType: "mas" }, false))
      .toMatchObject({ checkType: "mas", fromBand: "na", toBand: "na" });
    const confirmed: ReviewFacts = { ...state, decisions: [{ kind: "confirm_na", checkType: "mas" }] };
    expect(planDecision(confirmed, { kind: "approve", expectedStatus: "in_review" }, false))
      .toMatchObject({ status: "approved" });
  });

  it("AC-REVIEW-08.2 refuses an approval submitted against a status that has changed", () => {
    expect(planDecision({ ...facts, status: "rejected" }, { kind: "approve", expectedStatus: "in_review" }, false))
      .toMatchObject({ error: "STALE_VERSION" });
  });
});
