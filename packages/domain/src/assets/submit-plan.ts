import type { Channel, CheckType, Intent } from "@bcai/contracts";

interface RuleScope {
  checkType: CheckType;
  channels: readonly string[];
  intents: readonly string[];
}

const CHECKS = ["logo", "brand", "mas"] as const;

export function initialCheckRuns(channel: Channel, intent: Intent, rules: readonly RuleScope[], claimCount: number) {
  return CHECKS.map((checkType) => {
    let naReason: string | null = null;
    if (checkType === "mas") {
      if (intent === "brand_identity" && claimCount === 0) naReason = "No product, rate or claim (brand identity)";
    } else if (intent !== "unclear" && !rules.some((rule) =>
      rule.checkType === checkType &&
      (rule.channels.length === 0 || rule.channels.includes(channel)) &&
      (rule.intents.length === 0 || rule.intents.includes(intent)),
    )) {
      naReason = "No applicable rule in the mapped pack.";
    }
    return { checkType, status: naReason ? "na" as const : "pending" as const, naReason };
  });
}
