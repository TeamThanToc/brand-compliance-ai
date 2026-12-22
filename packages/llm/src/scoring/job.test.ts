// Owner: M2 (Ownership.md). The scoring job end to end against the in-memory store and a scripted provider
// (FR-SCORE-01 … 06). The Postgres store plugs into the same ScoringStore port in apps/api.
import { describe, expect, it } from "vitest";
import { FindingSchema } from "@bcai/contracts";
import { UNCLEAR_SCOPE_EVIDENCE } from "./domain.js";
import { LlmError } from "../provider.js";
import { createMemoryStore } from "./memory-store.js";
import { runScoringJob } from "./job.js";
import { CHECK_PROMPTS, PROMPT_VERSION } from "./prompts.js";
import { OUTPUT_SCHEMA_VERSION } from "./output.js";
import { NF_LG_09, checkOf, cleanOutput, pendingRuns, sampleVersion, scriptedProvider } from "./testing.js";

const NOW = new Date("2026-12-07T10:00:00.000Z");
const now = () => NOW;

function setup(versionExtra: Parameters<typeof sampleVersion>[1] = {}) {
  const version = sampleVersion("v-1", versionExtra);
  const runs = pendingRuns("v-1");
  const store = createMemoryStore({ versions: [version], runs });
  return { store, runs };
}

describe("scoring job", () => {
  it("AC-SCORE-01.4 intent unclear: all three checks run and each result has a scope manual_check finding", async () => {
    const { store } = setup({ intent: "unclear" });
    const { provider, log } = scriptedProvider(() => cleanOutput({ model_score: 95 }));
    const out = await runScoringJob("v-1", { store, provider, now });

    expect(log.calls.map(checkOf).sort()).toEqual(["brand", "logo", "mas"]);
    const results = store.resultsFor("v-1");
    expect(results).toHaveLength(3);
    for (const r of results) {
      expect(r.findings.some((f) => f.kind === "manual_check" && f.evidence === UNCLEAR_SCOPE_EVIDENCE)).toBe(true);
      expect(r.band).toBe("review"); // G5: a manual check keeps it out of PASS
      expect(r.gatesApplied).toContain("G5");
    }
    expect(out.settled).toBe("in_review");
  });

  it("AC-SCORE-03.2 a run already running with a valid lease: a duplicate message makes no second call", async () => {
    const { store, runs } = setup();
    await store.takeLease(runs[1]!.id, NOW, 150_000); // another delivery holds Check 02
    const { provider, log } = scriptedProvider();
    const out = await runScoringJob("v-1", { store, provider, now });

    expect(log.calls.map(checkOf).sort()).toEqual(["logo", "mas"]);
    expect(store.state.runs.get(runs[1]!.id)!.status).toBe("running");
    expect(out.settled).toBeNull(); // the other delivery will settle the version
    // A second message while everything is settled or leased calls nothing.
    const again = await runScoringJob("v-1", { store, provider, now });
    expect(again.runs).toEqual([]);
    expect(log.calls).toHaveLength(2);
  });

  it("AC-SCORE-03.2 an expired lease is taken over, and attempts count every lease", async () => {
    const { store, runs } = setup();
    await store.takeLease(runs[0]!.id, new Date(NOW.getTime() - 200_000), 150_000);
    const { provider, log } = scriptedProvider();
    await runScoringJob("v-1", { store, provider, now });
    expect(log.calls).toHaveLength(3);
    expect(store.state.runs.get(runs[0]!.id)!.attempts).toBe(2);
  });

  it("AC-SCORE-03.3 LLM_MODEL changed in configuration: the next version's results record the new model id", async () => {
    const { store } = setup();
    const { provider } = scriptedProvider(undefined, "gemini-2.5-flash-lite");
    await runScoringJob("v-1", { store, provider, now });
    expect(store.resultsFor("v-1").map((r) => r.modelId)).toEqual(["gemini-2.5-flash-lite", "gemini-2.5-flash-lite", "gemini-2.5-flash-lite"]);
  });

  it("AC-SCORE-04.3 a response that is not valid JSON twice in a row: the run ends failed with invalid_output and no result is stored", async () => {
    const { store, runs } = setup();
    const { provider } = scriptedProvider((req) => (checkOf(req) === "brand" ? "this is not json" : cleanOutput()));
    const first = await runScoringJob("v-1", { store, provider, now });
    expect(first.retry).toBe(true);
    expect(store.state.runs.get(runs[1]!.id)!.status).toBe("pending");

    const second = await runScoringJob("v-1", { store, provider, now });
    const brand = store.state.runs.get(runs[1]!.id)!;
    expect(brand.status).toBe("failed");
    expect(brand.errorCode).toBe("invalid_output");
    expect(store.resultsFor("v-1").filter((r) => r.checkType === "brand")).toEqual([]);
    expect(second.settled).toBe("scoring_failed");
  });

  it("AC-SCORE-04.3 an answer that is JSON but breaks the schema counts the same as invalid JSON", async () => {
    const { store, runs } = setup();
    const { provider } = scriptedProvider((req) => (checkOf(req) === "mas" ? JSON.stringify({ model_score: "high" }) : cleanOutput()));
    await runScoringJob("v-1", { store, provider, now });
    await runScoringJob("v-1", { store, provider, now });
    expect(store.state.runs.get(runs[2]!.id)!.errorCode).toBe("invalid_output");
  });

  it("AC-SCORE-04.2 a finding citing a code outside the pack is kept unverified and cannot cause a FAIL", async () => {
    const { store } = setup();
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "logo"
        ? cleanOutput({
            model_score: 5,
            findings: [{ kind: "violation", rule_code: "NF-LG-99", quote: NF_LG_09, evidence: "Partner logo top right", page: 1, region: { x: 0.7, y: 0, width: 0.3, height: 0.1 }, severity: "blocking", confidence: 0.95 }],
          })
        : cleanOutput(),
    );
    await runScoringJob("v-1", { store, provider, now });
    const logo = store.resultsFor("v-1").find((r) => r.checkType === "logo")!;
    expect(logo.findings[0]).toMatchObject({ ruleCode: "NF-LG-99", ruleId: null, quoteVerified: false });
    expect(logo.band).toBe("review");
    expect(logo.gatesApplied).toEqual(["G3"]);
  });

  it("AC-SCORE-05.1 a verified blocking NF-LG-09 finding lowers a model score of 95 to FAIL with G1 in the stored result", async () => {
    const { store } = setup();
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "logo"
        ? cleanOutput({
            model_score: 95,
            reason: "A third-party mark sits next to the Nera logo.",
            findings: [{ kind: "violation", rule_code: "NF-LG-09", quote: NF_LG_09, evidence: "Foreign mark, page 1, top right", page: 1, region: { x: 0.7, y: 0, width: 0.3, height: 0.1 }, severity: "minor", confidence: 0.8 }],
            detected_marks: [{ name: "PartnerBank", page: 1, region: { x: 0.7, y: 0, width: 0.3, height: 0.1 }, matched_allowed_mark: null, confidence: 0.9 }],
          })
        : cleanOutput(),
    );
    await runScoringJob("v-1", { store, provider, now });
    const logo = store.resultsFor("v-1").find((r) => r.checkType === "logo")!;
    expect(logo).toMatchObject({ modelScore: 95, finalScore: 30, band: "fail", gatesApplied: ["G1"] });
    // The catalogue's severity counts, not the model's.
    expect(logo.findings[0]).toMatchObject({ ruleId: "r-lg09", severity: "blocking", quoteVerified: true });
  });

  it("a succeeded run stores every field needed to explain and reproduce it", async () => {
    const { store, runs } = setup({ channel: "print" });
    const { provider } = scriptedProvider();
    await runScoringJob("v-1", { store, provider, now });
    const mas = store.resultsFor("v-1").find((r) => r.checkType === "mas")!;
    expect(mas).toEqual({
      id: expect.any(String),
      runId: runs[2]!.id,
      versionId: "v-1",
      checkType: "mas",
      modelScore: 90,
      finalScore: 90,
      band: "pass",
      gatesApplied: [],
      reason: "No problem found against the rules given.",
      scopeNote: "FSG-03 formally covers digital media; applied to all channels by client decision",
      uncertainty: "low",
      modelId: "gemini-2.5-flash",
      promptVersion: PROMPT_VERSION,
      schemaVersion: OUTPUT_SCHEMA_VERSION,
      rawRef: `raw/${runs[2]!.id}.json`,
      reused: false,
      reusedFromResultId: null,
      marksReliedOn: [],
      createdAt: NOW,
      findings: [],
    });
    expect(store.state.raw.get(mas.rawRef)).toContain('"model_score":90');
  });

  it("each check gets its own static prompt and only its applicable rules", async () => {
    const { store } = setup();
    const { provider, log } = scriptedProvider();
    await runScoringJob("v-1", { store, provider, now });
    for (const req of log.calls) {
      expect(req.system).toBe(CHECK_PROMPTS[checkOf(req)]);
      const rules = req.parts.find((p) => p.kind === "text" && p.text.startsWith("RULES"));
      const codes = rules?.kind === "text" ? [...rules.text.matchAll(/"code":"([^"]+)"/g)].map((m) => m[1]) : [];
      expect(codes.length).toBeGreaterThan(0);
      if (checkOf(req) === "logo") expect(codes).toEqual(["NF-LG-09", "NF-LG-04"]);
      if (checkOf(req) === "mas") expect(codes).toEqual(["FSG-03-5.3"]);
    }
  });

  it("a safety block fails the run at once; the version goes to scoring_failed and the file is deleted", async () => {
    const { store, runs } = setup();
    const { provider, log } = scriptedProvider((req) => (checkOf(req) === "mas" ? new LlmError("blocked", "blocked", { transient: false }) : cleanOutput()));
    const out = await runScoringJob("v-1", { store, provider, now });
    expect(store.state.runs.get(runs[2]!.id)).toMatchObject({ status: "failed", errorCode: "blocked", attempts: 1 });
    expect(out.settled).toBe("scoring_failed");
    expect(log.deletes).toEqual(["files/f1"]);
  });

  it("a version that is no longer scoring calls nothing and only cleans up the provider copy", async () => {
    const { store } = setup();
    store.setVersionStatus("v-1", "discarded");
    const { provider, log } = scriptedProvider();
    const out = await runScoringJob("v-1", { store, provider, now });
    expect(out.runs).toEqual([]);
    expect(log.calls).toEqual([]);
    expect(log.uploads).toBe(0);
  });

  it("AC-SCORE-05.1 deterministic G4 triggers on an unsourced claim and unreadable areas have valid severity", async () => {
    const { store } = setup({ claims: [{ text: "Best rate", hasSource: false }] });
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "brand"
        ? cleanOutput({ model_score: 95, unreadable_areas: [{ page: 1, region: { x: 0, y: 0, width: 0.2, height: 0.2 }, note: "Blurry" }] })
        : cleanOutput(),
    );
    await runScoringJob("v-1", { store, provider, now });
    const brand = store.resultsFor("v-1").find((r) => r.checkType === "brand")!;
    expect(brand.band).toBe("review");
    expect(brand.gatesApplied).toEqual(["G4", "G6"]);
    expect(brand.findings.every((f) => f.severity === "blocking" || f.severity === "major" || f.severity === "minor")).toBe(true);
    expect(brand.findings.some((f) => f.kind === "missing_evidence")).toBe(true);
  });

  it("AC-SCORE-08.2 failRun records fixed safe error messages instead of raw provider errors", async () => {
    const { store, runs } = setup();
    let captured = "";
    const origFail = store.failRun.bind(store);
    store.failRun = async (id, code, message, at) => {
      captured = message;
      return origFail(id, code, message, at);
    };
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "mas" ? new LlmError("blocked", "raw secret provider detail xyz", { transient: false }) : cleanOutput(),
    );
    await runScoringJob("v-1", { store, provider, now });
    expect(store.state.runs.get(runs[2]!.id)!.errorCode).toBe("blocked");
    expect(captured).toBe("AI could not assess");
    expect(captured).not.toContain("raw secret");
  });

  it("AC-SCORE-04.1 fills missing region.label from model findings and unreadable areas", async () => {
    const { store } = setup();
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "brand"
        ? cleanOutput({
            model_score: 65,
            findings: [{
              kind: "violation",
              rule_code: "NF-BG-01",
              quote: "Quote of rule NF-BG-01.",
              evidence: "Missing headline contrast",
              page: 2,
              region: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 },
              severity: "major",
              confidence: 0.9,
            }],
            unreadable_areas: [{ page: 1, region: { x: 0, y: 0, width: 0.2, height: 0.2 }, note: "Low DPI" }],
          })
        : cleanOutput(),
    );
    await runScoringJob("v-1", { store, provider, now });
    const brand = store.resultsFor("v-1").find((r) => r.checkType === "brand")!;
    expect(brand.findings).toHaveLength(2);
    for (const f of brand.findings) {
      expect(() =>
        FindingSchema.parse({
          id: "01950000-0000-7000-8000-000000000001",
          resultId: brand.id,
          ...f,
        }),
      ).not.toThrow();
    }
    expect(brand.findings[0]?.region.label).toBe("Page 2");
    expect(brand.findings[1]?.region.label).toBe("Page 1");
  });
});

it("AC-SCORE-05.3 a detected third-party mark without a matching permission cannot silently pass", async () => {
  const { store } = setup();
  const { provider } = scriptedProvider(req => checkOf(req) === "logo" ? cleanOutput({
    detected_marks: [{ name:"Partner Bank", page:1, region:{x:0,y:0,width:0.2,height:0.2}, matched_allowed_mark:"not supplied",confidence:0.9 }]
  }) : cleanOutput());
  await runScoringJob("v-1", { store, provider, now });
  const logo = store.resultsFor("v-1").find(r=>r.checkType==="logo")!;
  expect(logo.band).toBe("review");
  expect(logo.findings.some(f=>f.kind==="manual_check")).toBe(true);
});

it.each([
  ["Nera Finance", null, "pass"],
  ["Nera", null, "pass"],
  ["Partner", " PARTNER ", "pass"],
  ["Partner", null, "review"],
  ["Partner", "Expired", "review"],
] as const)("AC-SCORE-05.3 verifies the permission for %s matched to %s", async (name, match, expected) => {
  const { store } = setup();
  store.state.allowedMarks = [{ id: "allowed", label: "Partner", mimeType: "image/png", fileUri: "files/partner" }];
  const { provider } = scriptedProvider(req => checkOf(req) === "logo" ? cleanOutput({
    detected_marks: [{ name, page: 1, region: { x: 0, y: 0, width: 0.1, height: 0.1 }, matched_allowed_mark: match, confidence: 0.9 }],
  }) : cleanOutput());
  await runScoringJob("v-1", { store, provider, now });
  expect(store.resultsFor("v-1").find(r => r.checkType === "logo")?.band).toBe(expected);
});

it("AC-SCORE-05.3 requires frame-level evidence for multi-page offers", async () => {
  const { store } = setup({ intent: "product_offer", channel: "social", pageCount: 3 });
  const { provider } = scriptedProvider();
  await runScoringJob("v-1", { store, provider, now });
  for (const r of store.resultsFor("v-1")) {
    expect(r.band).toBe(r.checkType === "logo" ? "pass" : "review");
  }
});
it("AC-SCORE-05.3 requires review for an offer without registered evidence", async () => {
  const { store } = setup({ intent: "product_offer", channel: "social", claims: [] });
  const { provider } = scriptedProvider();
  await runScoringJob("v-1", { store, provider, now });
  expect(store.resultsFor("v-1").find(r => r.checkType === "mas")?.band).toBe("review");
});
