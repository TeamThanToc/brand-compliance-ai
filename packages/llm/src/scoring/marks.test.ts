// Owner: M2 (Ownership.md). Check 01 records which allowed marks it relied on, so release gate 6 can re-check
// their validity on the release date (FR-REL-02 gate 6, FR-CAMP-04; Data.md `check_result.marks_relied_on`;
// bug report item 6). Checks 02 and 03 rely on none.
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "./memory-store.js";
import { runScoringJob } from "./job.js";
import { checkOf, cleanOutput, pendingRuns, sampleVersion, scriptedProvider } from "./testing.js";

const now = () => new Date("2026-12-07T10:00:00.000Z");
const PAYNOW = { id: "mk-paynow", label: "PayNow Singapore", fileUri: "files/paynow", mimeType: "image/png" };
const VISA = { id: "mk-visa", label: "Visa", fileUri: "files/visa", mimeType: "image/png" };
const REGION = { x: 0.7, y: 0, width: 0.2, height: 0.1 };

function setup(matched: (string | null)[]) {
  const store = createMemoryStore({ versions: [sampleVersion("v-1")], runs: pendingRuns("v-1") });
  store.state.allowedMarks = [PAYNOW, VISA];
  const { provider, log } = scriptedProvider((req) =>
    checkOf(req) === "logo"
      ? cleanOutput({ detected_marks: matched.map((m) => ({ name: m ?? "Unknown", page: 1, region: REGION, matched_allowed_mark: m, confidence: 0.9 })) })
      : cleanOutput(),
  );
  return { store, provider, log };
}

const marksOf = (store: ReturnType<typeof createMemoryStore>, versionId: string) =>
  Object.fromEntries(store.resultsFor(versionId).map((r) => [r.checkType, r.marksReliedOn]));

describe("FR-REL-02 marks relied on by Check 01", () => {
  it("FR-REL-02 records the allowed mark Check 01 matched, and none for Checks 02 and 03", async () => {
    const { store, provider } = setup(["PayNow Singapore"]);
    await runScoringJob("v-1", { store, provider, now });
    expect(marksOf(store, "v-1")).toEqual({ logo: ["mk-paynow"], brand: [], mas: [] });
  });

  it("FR-REL-02 matches the label without regard to case or spacing", async () => {
    const { store, provider } = setup(["  paynow   SINGAPORE "]);
    await runScoringJob("v-1", { store, provider, now });
    expect(marksOf(store, "v-1").logo).toEqual(["mk-paynow"]);
  });

  it("FR-REL-02 a returned label that names no mark given counts every mark given", async () => {
    const { store, provider } = setup(["PayNow"]);
    await runScoringJob("v-1", { store, provider, now });
    expect(marksOf(store, "v-1").logo).toEqual(["mk-paynow", "mk-visa"]);
  });

  it("FR-REL-02 a mark that matches no allowed mark relies on none", async () => {
    const { store, provider } = setup([null]);
    await runScoringJob("v-1", { store, provider, now });
    expect(marksOf(store, "v-1").logo).toEqual([]);
  });

  it("FR-SCORE-12 a reused result keeps the marks the original relied on", async () => {
    const same = "f".repeat(64);
    const store = createMemoryStore({
      versions: [sampleVersion("v-2", { sha256: same }), sampleVersion("v-3", { sha256: same })],
      runs: [...pendingRuns("v-2"), ...pendingRuns("v-3")],
    });
    store.state.allowedMarks = [PAYNOW, VISA];
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "logo" ? cleanOutput({ detected_marks: [{ name: "Visa", page: 1, region: REGION, matched_allowed_mark: "Visa", confidence: 0.9 }] }) : cleanOutput(),
    );
    await runScoringJob("v-2", { store, provider, now });
    await runScoringJob("v-3", { store, provider, now });
    const reused = store.resultsFor("v-3").find((r) => r.checkType === "logo")!;
    expect(reused).toMatchObject({ reused: true, marksReliedOn: ["mk-visa"] });
  });
});
