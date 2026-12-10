/// <reference lib="webworker" />

import type { Rule, RulePack } from "@bcai/contracts";

type ManifestRule = Pick<Rule, "id" | "code" | "standardText" | "status" | "appliesTo">;

export function canPublishRules(rules: readonly ManifestRule[]) {
  return rules.length > 0 && rules.every((rule) => rule.status === "approved" && rule.appliesTo === "asset");
}

export async function packManifest(rules: readonly ManifestRule[], qaCaseRefs: string[]): Promise<RulePack["manifest"]> {
  const encoder = new TextEncoder();
  const entries = await Promise.all(rules.map(async (rule) => {
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(rule.standardText));
    const textHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return { ruleId: rule.id, code: rule.code, textHash };
  }));
  return { rules: entries, qaCaseRefs };
}
