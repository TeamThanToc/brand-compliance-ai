import { expect, it } from "vitest";
import { canPublishRules, packManifest } from "./pack-manifest.js";

const draft = { id: "rule-1", code: "NF-LG-01", standardText: "Keep the mark clear.", status: "draft", appliesTo: "asset" } as const;
const approved = { ...draft, status: "approved" } as const;

it("AC-RULE-04.2 allows an approved asset rule and refuses a draft or a process rule", () => {
  expect(canPublishRules([draft])).toBe(false);
  expect(canPublishRules([approved])).toBe(true);
  expect(canPublishRules([{ ...approved, appliesTo: "process" }])).toBe(false);
});

it("AC-RULE-05.2 creates a manifest with the approved rule ID, code and text hash", async () => {
  const manifest = await packManifest([approved], ["QA-01"]);
  expect(manifest.qaCaseRefs).toEqual(["QA-01"]);
  expect(manifest.rules).toEqual([{ ruleId: approved.id, code: approved.code, textHash: expect.stringMatching(/^[a-f0-9]{64}$/) }]);
  expect(await packManifest([{ ...approved, standardText: "A different standard." }], []))
    .not.toEqual(await packManifest([approved], []));
});
