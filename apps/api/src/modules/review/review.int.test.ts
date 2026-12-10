import { ReviewQueueItemSchema, type Band } from "@bcai/contracts";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppDeps, Session } from "../../env.js";
import { adminRejectApproved } from "../release/admin-reject.js";
import { submitReviewDecision } from "./decision-repository.js";
import { readQueueCandidates } from "./queue-repository.js";
import type { QueueCandidate } from "./queue.js";

vi.mock("./queue-repository.js", () => ({ readQueueCandidates: vi.fn() }));
vi.mock("../release/admin-reject.js", async (orig) => ({
  ...(await orig<typeof import("../release/admin-reject.js")>()),
  adminRejectApproved: vi.fn(),
}));
vi.mock("./review-db.js", async (orig) => ({
  ...(await orig<typeof import("./review-db.js")>()),
  withReviewDb: vi.fn(async (_env, run) => run({} as never)),
}));

const checker: Session = { userId: "maker-and-checker", orgRole: "member" };
const deadline = "2026-12-20T12:00:00.000Z";
const age = "2026-12-07T12:00:00.000Z";

function candidate(versionId: string, overrides: Partial<QueueCandidate> = {}): QueueCandidate {
  return {
    versionId,
    displayRef: `AS-101 ${versionId}`,
    assetId: "asset-a",
    assetName: "Campaign artwork",
    campaignId: "campaign-a",
    campaignName: "Campaign A",
    reviewDeadline: deadline,
    channel: "social",
    checkBands: { logo: "pass", brand: "pass", mas: "na" },
    escalated: false,
    inReviewSince: age,
    preparedBy: "another-maker",
    status: "in_review",
    ...overrides,
  };
}

function setup(rows: QueueCandidate[], session: Session | null = checker, enabled = true) {
  const readCandidates = vi.mocked(readQueueCandidates);
  readCandidates.mockReset();
  readCandidates.mockResolvedValue(rows);
  const deps: AppDeps = {
    version: "test",
    now: () => new Date(age),
    resolveSession: async () => session,
    probes: {
      database: async () => undefined,
      r2: async () => undefined,
      llmProvider: async () => ({}),
    },
    flags: { isEnabled: async (key) => enabled && key === "review.enabled" },
    logSink: () => undefined,
    newRequestId: () => "req-00000001",
  };
  return { app: createApp(deps), readCandidates };
}

describe("GET /api/review-queue", () => {
  it("AC-REVIEW-01.1 excludes the Checker's own and non-review versions", async () => {
    const { app, readCandidates } = setup([
      candidate("v3", { preparedBy: checker.userId }),
      candidate("v2", { status: "approved" }),
      candidate("v1"),
    ]);

    const response = await app.request("/api/review-queue", undefined, {});
    expect(response.status).toBe(200);
    const items = ReviewQueueItemSchema.array().parse(await response.json());
    expect(items.map((item) => item.versionId)).toEqual(["v1"]);
    expect(readCandidates).toHaveBeenCalledWith(checker.userId, expect.anything());
  });

  it("AC-REVIEW-01.2 orders by deadline, worst applicable band and age, with no deadline last", async () => {
    const withBand = (logo: Band): QueueCandidate["checkBands"] => ({ logo, brand: "pass", mas: "na" });
    const { app } = setup([
      candidate("older-review", { checkBands: withBand("review"), inReviewSince: "2026-12-05T10:00:00.000Z" }),
      candidate("newer-fail", { checkBands: withBand("fail") }),
      candidate("no-deadline", { reviewDeadline: null, checkBands: withBand("fail") }),
      candidate("older-fail", { checkBands: withBand("fail"), inReviewSince: "2026-12-06T13:00:00.000Z" }),
      candidate("soon-pass", { reviewDeadline: "2026-12-12T12:00:00.000Z" }),
    ]);

    const response = await app.request("/api/review-queue", undefined, {});
    expect(response.status).toBe(200);
    const items = ReviewQueueItemSchema.array().parse(await response.json());
    expect(items.map(({ versionId, overallBand }) => [versionId, overallBand])).toEqual([
      ["soon-pass", "pass"],
      ["older-fail", "fail"],
      ["newer-fail", "fail"],
      ["older-review", "review"],
      ["no-deadline", "fail"],
    ]);
  });

  it("applies campaign, channel, band and escalation filters together", async () => {
    const selected: Partial<QueueCandidate> = {
      channel: "print",
      escalated: true,
      checkBands: { logo: "fail", brand: "review", mas: "na" },
    };
    const { app } = setup([
      candidate("match", selected),
      candidate("not-escalated", { ...selected, escalated: false }),
      candidate("other-channel", { ...selected, channel: "email" }),
      candidate("other-campaign", { ...selected, campaignId: "campaign-b" }),
      candidate("other-band", { ...selected, checkBands: { logo: "pass", brand: "review", mas: "na" } }),
      candidate("draft", { ...selected, status: "draft" }),
    ]);
    const query = "/api/review-queue?campaignId=campaign-a&channel=print&band=fail";
    const filtered = await app.request(`${query}&escalatedOnly=true`);
    const all = await app.request(`${query}&escalatedOnly=false`);
    expect(ReviewQueueItemSchema.array().parse(await filtered.json()).map(({ versionId }) => versionId)).toEqual(["match"]);
    expect(ReviewQueueItemSchema.array().parse(await all.json()).map(({ versionId }) => versionId)).toEqual(["match", "not-escalated"]);
  });

  it("checks the review flag and the signed-in session before reading the queue", async () => {
    const anonymous = setup([], null);
    const off = setup([], checker, false);
    expect((await anonymous.app.request("/api/review-queue")).status).toBe(403);
    expect((await off.app.request("/api/review-queue")).status).toBe(404);
    expect(anonymous.readCandidates).not.toHaveBeenCalled();
    expect(off.readCandidates).not.toHaveBeenCalled();
  });

  it("AC-REL-07.1 delegates approved-version reject decisions to M4 adminRejectApproved", async () => {
    const expected = { id: "dec-admin-1", displayId: "DEC-001", versionId: "ver-1", kind: "reject" } as never;
    vi.mocked(adminRejectApproved).mockResolvedValueOnce(expected);
    const out = await submitReviewDecision({ DATABASE_URL: "mock" }, {
      versionId: "ver-1",
      session: { userId: "usr-an", orgRole: "member" },
      input: { kind: "reject", expectedStatus: "approved", comment: "Legal requested updated footer wording." },
      key: "idem_12345678",
      requestId: "req-1",
      now: new Date(age),
    });
    expect(out).toBe(expected);
    expect(adminRejectApproved).toHaveBeenCalledWith(expect.objectContaining({
      versionId: "ver-1",
      input: { expectedStatus: "approved", comment: "Legal requested updated footer wording.", idempotencyKey: "idem_12345678" },
    }));
  });
});
