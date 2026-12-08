// Owner: M4 (Ownership.md). AC-HIST-01.3 on the history the demo flow actually writes: the prototype's
// fake server (the demo the team runs, ADR-060) takes a version through UC-01, UC-03, UC-04, UC-07 and
// UC-13, with refused attempts, and every row it records is checked against the history rules of
// packages/domain (the same buildAuditRow() the API uses). When the real API serves the demo, this
// flow moves to e2e/uc13-history.spec.ts.
import type { AuditEvent } from "@bcai/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, resetForTest } from "../../data/mock/db";
import { demo, mockClient } from "../../data/mock";
import { approvalBlockers } from "../../lib/review-rules";
import { SYSTEM_ACTOR, buildAuditRow, isAboutVersion, type AuditContext } from "../../../../../packages/domain/src/history/index.js";

let seq = 0;
const key = () => `demo-flow-${++seq}`;
const advance = (seconds: number) => vi.setSystemTime(new Date(Date.now() + seconds * 1000));

async function refused(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
  throw new Error("expected the request to be refused");
}

/** Runs the demo and returns the history rows it wrote. */
async function runDemoFlow(): Promise<AuditEvent[]> {
  const before = db().auditEvents.length;

  // UC-01: Mai prepares and submits v1.
  await demo.signInAs("usr_mai");
  const asset = await mockClient.createAsset("cmp_q1", { name: "Demo flow standee" });
  const v = await mockClient.uploadVersion(asset.id, {
    fileName: "standee.pdf",
    mime: "application/pdf",
    sizeBytes: 482113,
    pageCount: 1,
    sha256: "e".repeat(64),
    idempotencyKey: key(),
  });
  await mockClient.updateSubmissionRecord(v.id, { channel: "print", intent: "product_offer", caption: "Save more with Nera" });
  const claim = await mockClient.addClaim(v.id, { text: "Up to 3.1% p.a. on savings", sourceRef: "Rate sheet Q1" });
  await mockClient.updateClaim(v.id, claim.id, { limits: "First 50,000 SGD" });
  demo.setScoringOutcome("timeout");
  await mockClient.submitVersion(v.id, key());

  // UC-03: scoring fails, then Retry.
  advance(60);
  await mockClient.getScoringProgress(v.id);
  demo.setScoringOutcome("fail");
  await mockClient.retryScoring(v.id);
  advance(60);
  await mockClient.getScoringProgress(v.id);

  // A Maker may not approve (refused and recorded).
  expect(await refused(mockClient.submitDecision(v.id, { kind: "approve", expectedStatus: "in_review", idempotencyKey: key(), tickedManualFindingIds: [] }))).toBe("FORBIDDEN");

  // UC-04: Chi overrides what blocks approval, confirms N/A, ticks manual checks and approves.
  await demo.signInAs("usr_chi");
  let detail = await mockClient.getVersionDetail(v.id);
  for (const b of approvalBlockers(detail, new Set())) {
    if (b.kind === "fail")
      await mockClient.submitDecision(v.id, {
        kind: "override",
        checkType: b.checkType,
        toBand: "pass",
        comment: "Partner mark is on the campaign's allowed list.",
        evidenceFileName: "allowed-mark.png",
        expectedStatus: "in_review",
        idempotencyKey: key(),
      });
    if (b.kind === "na") await mockClient.submitDecision(v.id, { kind: "confirm_na", checkType: b.checkType, expectedStatus: "in_review", idempotencyKey: key() });
  }
  detail = await mockClient.getVersionDetail(v.id);
  const manual = approvalBlockers(detail, new Set()).flatMap((b) => (b.kind === "manual" && b.findingId ? [b.findingId] : []));
  await mockClient.submitDecision(v.id, { kind: "approve", expectedStatus: "in_review", idempotencyKey: key(), tickedManualFindingIds: manual });

  // UC-12: Dung is not an Admin of this campaign and cannot release (refused and recorded).
  await demo.signInAs("usr_dung");
  expect(await refused(mockClient.releaseVersion(v.id, key()))).toBe("FORBIDDEN");

  // UC-07: An releases; UC-13: An reads the history and the activity; Mai may not read the activity.
  await demo.signInAs("usr_an");
  await mockClient.releaseVersion(v.id, key());
  await mockClient.listVersionHistory(v.id);
  await mockClient.listCampaignActivity("cmp_q1", { outcome: "denied" });
  await demo.signInAs("usr_mai");
  expect(await refused(mockClient.listCampaignActivity("cmp_q1"))).toBe("FORBIDDEN");
  await mockClient.signOut();

  return db().auditEvents.slice(before);
}

const contextOf = (e: AuditEvent): AuditContext => ({
  actor: e.actorId === "system" ? SYSTEM_ACTOR : { userId: e.actorId, roles: e.actorRoles },
  requestId: e.requestId,
});

describe("FR-HIST-01 history written by the demo flow", () => {
  let rows: AuditEvent[] = [];

  beforeAll(async () => {
    // Only Date is faked: the fixture campaign is active on this day and scoring settles when time moves.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T09:00:00Z"));
    resetForTest();
    rows = await runDemoFlow();
  }, 60_000);
  afterAll(() => vi.useRealTimers());

  it("records every step of the demo, including the refused attempts", () => {
    const actions = new Set(rows.map((r) => r.action));
    for (const a of ["ASSET_CREATED", "VERSION_UPLOADED", "VERSION_SUBMITTED", "SCORING_RETRIED", "RUN_SUCCEEDED", "VERSION_APPROVED", "VERSION_RELEASED", "SIGNED_IN", "SIGNED_OUT"])
      expect(actions, a).toContain(a);
    expect(rows.filter((r) => r.outcome === "denied").length).toBeGreaterThanOrEqual(3);
  });

  it("AC-HIST-01.3 runs the demo flow and finds no history row about a version without its version_id", () => {
    const missing = rows.filter((r) => isAboutVersion(r) && !r.versionId).map((r) => `#${r.id} ${r.action}`);
    expect(missing).toEqual([]);
    // Rows naming a run, decision, release or file are about a version too.
    expect(rows.filter((r) => r.runId || r.decisionId || r.releaseId || r.fileSha256).every((r) => r.versionId)).toBe(true);
  });

  it("AC-HIST-01.3 every row the demo wrote passes the history rules the API enforces", () => {
    const broken = rows.flatMap((r) => {
      try {
        buildAuditRow(contextOf(r), r);
        return [];
      } catch (e) {
        return [`#${r.id} ${r.action}: ${(e as Error).message}`];
      }
    });
    expect(broken).toEqual([]);
  });
});
