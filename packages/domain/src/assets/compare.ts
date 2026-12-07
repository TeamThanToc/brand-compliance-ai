import type { AssetVersion, CheckType, Claim, ClaimDiff, FindingDiff, VersionComparisonResponse, VersionDetailResponse } from "@bcai/contracts";

export function comparisonPredecessor<T extends Pick<AssetVersion, "versionNo" | "status">>(versions: readonly T[], currentNo: number) {
  const earlier = versions.filter((version) => version.versionNo < currentNo)
    .toSorted((left, right) => right.versionNo - left.versionNo);
  return earlier.find((version) => version.status !== "draft" && version.status !== "discarded") ?? earlier[0];
}

export type ComparableFinding = Omit<FindingDiff, "status">;
const findingKey = (finding: ComparableFinding) => JSON.stringify([finding.checkType, finding.ruleCode]);

export function compareFindings(previous: readonly ComparableFinding[], current: readonly ComparableFinding[]): FindingDiff[] {
  const latest = new Map(current.map((finding) => [findingKey(finding), finding]));
  const earlier = new Map(previous.map((finding) => [findingKey(finding), finding]));
  const changes: FindingDiff[] = [];
  for (const [key, finding] of latest) {
    changes.push({ ...finding, status: earlier.has(key) ? "unchanged" : "new" });
  }
  for (const [key, finding] of earlier) {
    if (!latest.has(key)) changes.push({ ...finding, status: "resolved" });
  }
  return changes;
}

const CLAIM_FIELDS = ["text", "sourceRef", "sourceFileName", "limits", "validUntil", "location"] as const;

function sameClaim(left: Claim, right: Claim) {
  return CLAIM_FIELDS.every((field) => left[field] === right[field]);
}

function claimChanges(previous: readonly Claim[], current: readonly Claim[]): ClaimDiff[] {
  const remaining = [...previous];
  const changes: ClaimDiff[] = [];
  for (const claim of current) {
    const exact = remaining.findIndex((other) => sameClaim(other, claim));
    const index = exact >= 0 ? exact : remaining.findIndex((other) => other.text === claim.text || other.sourceRef === claim.sourceRef);
    const old = index >= 0 ? remaining.splice(index, 1)[0] : undefined;
    changes.push({
      status: old ? (sameClaim(old, claim) ? "unchanged" : "changed") : "added",
      displayId: claim.displayId,
      previousText: old?.text ?? null,
      currentText: claim.text,
    });
  }
  for (const claim of remaining) {
    changes.push({ status: "removed", displayId: claim.displayId, previousText: claim.text, currentText: null });
  }
  return changes;
}

function visibleFindings(detail: VersionDetailResponse): ComparableFinding[] {
  const byResult = new Map(detail.results.map((result) => [result.id, result.checkType]));
  return detail.findings.flatMap((finding) => {
    const checkType = byResult.get(finding.resultId);
    return checkType ? [{ checkType, ruleCode: finding.ruleCode ?? finding.kind, summary: finding.evidence }] : [];
  });
}

function latestScore(detail: VersionDetailResponse, checkType: CheckType) {
  return detail.results.filter((result) => result.checkType === checkType)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.finalScore ?? null;
}

export function compareVersions(previous: VersionDetailResponse, current: VersionDetailResponse): VersionComparisonResponse {
  const metadataFields = ["channel", "intent", "caption", "landingUrl"] as const;
  return {
    previous,
    current,
    metadataChanges: metadataFields.flatMap((field) => {
      const previousValue = previous.version[field];
      const currentValue = current.version[field];
      return previousValue === currentValue ? [] : [{ field, previousValue, currentValue }];
    }),
    claimDiffs: claimChanges(previous.claims, current.claims),
    scoreDiffs: (["logo", "brand", "mas"] as const).map((checkType) => ({
      checkType,
      previousBand: previous.effectiveBands[checkType],
      currentBand: current.effectiveBands[checkType],
      previousScore: latestScore(previous, checkType),
      currentScore: latestScore(current, checkType),
    })),
    findingDiffs: compareFindings(visibleFindings(previous), visibleFindings(current)),
    channelMatched: previous.version.channel === current.version.channel ? current.version.channel : null,
  };
}
