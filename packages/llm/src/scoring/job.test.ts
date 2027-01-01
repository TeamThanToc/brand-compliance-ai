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
import { SCORING_SEED } from "./request.js";
import { NF_LG_09, SAMPLE_RULES, checkOf, cleanOutput, pendingRuns, sampleVersion, scriptedProvider } from "./testing.js";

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

  it("AC-SCORE-04.3 a provider fault before an invalid answer does not use up the one retry of invalid output", async () => {
    const { store, runs } = setup();
    let logoCalls = 0;
    const { provider, log } = scriptedProvider((req) => {
      if (checkOf(req) !== "logo") return cleanOutput();
      logoCalls += 1;
      if (logoCalls === 1) throw new LlmError("provider_error", "503", { transient: true });
      return logoCalls === 2 ? JSON.stringify({ model_score: "high" }) : cleanOutput();
    });
    for (let i = 0; i < 3; i++) await runScoringJob("v-1", { store, provider, now });
    expect(store.state.runs.get(runs[0]!.id)).toMatchObject({ status: "succeeded", attempts: 3, errorCode: null });
    // Each attempt asks with another seed: the same seed would return the same broken answer.
    const seeds = log.calls.filter((c) => checkOf(c) === "logo").map((c) => c.seed);
    expect(seeds[0]).toBe(SCORING_SEED);
    expect(new Set(seeds).size).toBe(3);
  });

  it("AC-SCORE-04.3 an invalid answer is logged with the run and the broken fields only", async () => {
    const { store, runs } = setup();
    const lines: Record<string, unknown>[] = [];
    const { provider } = scriptedProvider((req) => (checkOf(req) === "mas" ? cleanOutput({ model_score: 101, reason: "text read from the artwork" }) : cleanOutput()));
    await runScoringJob("v-1", { store, provider, now, log: (event, fields) => lines.push({ event, ...fields }) });
    expect(lines).toEqual([{ event: "scoring_output_invalid", runId: runs[2]!.id, checkType: "mas", attempt: 1, issues: ["model_score: too_big"] }]);
  });

  it("AC-SCORE-04.2 a finding citing a code outside the pack is kept unverified and cannot cause a FAIL", async () => {
    const { store } = setup();
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "logo"
        ? cleanOutput({
            model_score: 5,
            findings: [{ kind: "violation", rule_code: "NF-LG-99", rule_quote: NF_LG_09, artwork_quote: null, evidence: "Partner logo top right", page: 1, region: { x: 0.7, y: 0, width: 0.3, height: 0.1 }, severity: "blocking", confidence: 0.95 }],
          })
        : cleanOutput(),
    );
    await runScoringJob("v-1", { store, provider, now });
    const logo = store.resultsFor("v-1").find((r) => r.checkType === "logo")!;
    expect(logo.findings[0]).toMatchObject({ ruleCode: "NF-LG-99", ruleId: null, quoteVerified: false });
    expect(logo.band).toBe("review");
    expect(logo.gatesApplied).toEqual(["G3"]);
  });

  it("AC-SCORE-04.4 the rule's text is stored as the quote, never the artwork's words", async () => {
    const { store } = setup();
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "logo"
        ? cleanOutput({ findings: [{ kind: "violation", rule_code: "NF-LG-09", rule_quote: NF_LG_09, artwork_quote: "In partnership with PartnerBank", evidence: "Partner name beside the logo", page: 1, region: { x: 0.7, y: 0, width: 0.3, height: 0.1 }, severity: "blocking", confidence: 0.9 }] })
        : cleanOutput(),
    );
    await runScoringJob("v-1", { store, provider, now });
    const logo = store.resultsFor("v-1").find((r) => r.checkType === "logo")!;
    expect(logo.band).toBe("fail");
    expect(logo.findings[0]).toMatchObject({ quote: NF_LG_09, quoteVerified: true });
  });

  it("AC-SCORE-05.7 a fee of the register that the artwork leaves out fails Check 03 although the model gives 100", async () => {
    const fsg = { ...SAMPLE_RULES.find((r) => r.checkType === "mas")!, code: "FSG-03 §5.4" };
    const store = createMemoryStore({
      versions: [sampleVersion("v-1", { claims: [{ text: "3.1% p.a.", hasSource: true, limits: "S$25 opening fee." }], packRules: [fsg] })],
      runs: pendingRuns("v-1", ["mas"]),
    });
    const { provider } = scriptedProvider(() =>
      cleanOutput({ model_score: 100, conditions: [{ source: "register", source_quote: "S$25 opening fee.", fact: "S$25 opening fee", kind: "fee", artwork_quote: null, page: null, relation: "missing" }], printed_numbers: [{ page: 1, text: "3.1% p.a." }] }),
    );
    await runScoringJob("v-1", { store, provider, now });
    const [mas] = store.resultsFor("v-1");
    expect(mas).toMatchObject({ modelScore: 100, finalScore: 30, band: "fail", gatesApplied: ["G1"] });
    expect(mas!.findings).toEqual([expect.objectContaining({ kind: "violation", ruleCode: "FSG-03 §5.4", quote: fsg.standardText, quoteVerified: true })]);
    expect(mas!.reason).toContain("S$25");
  });

  it("AC-SCORE-05.11 a missing fee that the model reports too is stored once; its other breaches stay", async () => {
    const fsg = { ...SAMPLE_RULES.find((r) => r.checkType === "mas")!, code: "FSG-03 §5.4" };
    const store = createMemoryStore({
      versions: [sampleVersion("v-1", { claims: [{ text: "3.1% p.a.", hasSource: true, limits: "S$25 opening fee." }], packRules: [fsg] })],
      runs: pendingRuns("v-1", ["mas"]),
    });
    const own = (evidence: string) => ({ kind: "violation" as const, rule_code: fsg.code, rule_quote: fsg.standardText, artwork_quote: null, evidence, page: 1, region: { x: 0, y: 0, width: 1, height: 1 }, severity: "blocking" as const, confidence: 1 });
    const { provider } = scriptedProvider(() =>
      cleanOutput({
        model_score: 0, findings: [own("The asset omits the mandatory S$25 opening fee."), own("The disclosure is too faint to read.")],
        conditions: [{ source: "register", source_quote: "S$25 opening fee.", fact: "S$25 opening fee", kind: "fee", artwork_quote: null, page: null, relation: "missing" }], printed_numbers: [{ page: 1, text: "3.1% p.a." }],
      }),
    );
    await runScoringJob("v-1", { store, provider, now });
    const [mas] = store.resultsFor("v-1");
    expect(mas).toMatchObject({ band: "fail", gatesApplied: [] });
    expect(mas!.findings.map((f) => f.evidence)).toEqual([expect.stringContaining("S$25 is not printed on the artwork"), "The disclosure is too faint to read."]);
  });

  it("AC-SCORE-05.1 a verified blocking NF-LG-09 finding lowers a model score of 95 to FAIL with G1 in the stored result", async () => {
    const { store } = setup();
    const { provider } = scriptedProvider((req) =>
      checkOf(req) === "logo"
        ? cleanOutput({
            model_score: 95,
            reason: "A third-party mark sits next to the Nera logo.",
            findings: [{ kind: "violation", rule_code: "NF-LG-09", rule_quote: NF_LG_09, artwork_quote: null, evidence: "Foreign mark, page 1, top right", page: 1, region: { x: 0.7, y: 0, width: 0.3, height: 0.1 }, severity: "minor", confidence: 0.8 }],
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
    const { store } = setup({ measurements: [] }); // nothing measured, so every rule is the model's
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
              rule_quote: "Quote of rule NF-BG-01.",
              artwork_quote: null,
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

describe("FR-SCORE-05 measurements bind the score (ADR-071)", () => {
  const measured = (result: "pass" | "fail" | "unknown") => [{ rule: "NF-LG-04", result, evidence: "The logo is 159.0 CSS px wide.", page: 1 }];
  const logoOf = (store: ReturnType<typeof createMemoryStore>) => store.resultsFor("v-1").find((r) => r.checkType === "logo")!;

  it("AC-SCORE-05.5 a model PASS with a measured breach is stored as FAIL, with the measurement in the reason", async () => {
    const { store } = setup({ measurements: measured("fail") });
    const { provider } = scriptedProvider();
    await runScoringJob("v-1", { store, provider, now });
    expect(logoOf(store)).toMatchObject({ modelScore: 90, finalScore: 30, band: "fail", gatesApplied: ["G1"] });
    expect(logoOf(store).reason).toContain("NF-LG-04, page 1: Measured: The logo is 159.0 CSS px wide.");
    expect(store.resultsFor("v-1").filter((r) => r.checkType !== "logo").map((r) => r.band)).toEqual(["pass", "pass"]);
  });

  it("AC-SCORE-05.6 a submission without measurements ends in REVIEW, not PASS", async () => {
    const { store } = setup({ measurements: [] });
    const { provider } = scriptedProvider();
    await runScoringJob("v-1", { store, provider, now });
    expect(logoOf(store)).toMatchObject({ finalScore: 70, band: "review", gatesApplied: ["G5"] });
  });

  it("AC-SCORE-05.5 the model is asked only about rules that were not measured", async () => {
    for (const [measurements, asked] of [[measured("pass"), false], [measured("unknown"), true]] as const) {
      const { store } = setup({ measurements: [...measurements] });
      const { provider, log } = scriptedProvider();
      await runScoringJob("v-1", { store, provider, now });
      const parts = JSON.stringify(log.calls.find((c) => checkOf(c) === "logo")!.parts);
      expect(parts).toContain("NF-LG-09");
      expect(parts.includes("NF-LG-04")).toBe(asked);
    }
  });

  it("AC-SCORE-12.1 an earlier result is reused only when the measurements are the same", async () => {
    const same = { sha256: "a".repeat(64) };
    const versions = [sampleVersion("v-1", { ...same, measurements: [] }), sampleVersion("v-2", { ...same, measurements: measured("pass") }), sampleVersion("v-3", { ...same, measurements: measured("pass") })];
    const store = createMemoryStore({ versions, runs: versions.flatMap((v) => pendingRuns(v.id, ["logo"])) });
    const { provider, log } = scriptedProvider();
    for (const v of versions) await runScoringJob(v.id, { store, provider, now });
    expect(versions.map((v) => store.resultsFor(v.id)[0]).map((r) => [r!.band, r!.reused])).toEqual([["review", false], ["pass", false], ["pass", true]]);
    expect(log.calls).toHaveLength(2);
  });
});
