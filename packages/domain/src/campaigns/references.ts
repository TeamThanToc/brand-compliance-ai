import type { AllowedMark, Channel, RulePackStatus } from "@bcai/contracts";

export function canMapPack(
  pack: { status: RulePackStatus; market: string; channels: readonly Channel[] },
  market: string,
  channel: Channel,
): boolean {
  return pack.status === "published" && pack.market === market && pack.channels.includes(channel);
}

export function filterActiveMarks<T extends Pick<AllowedMark, "channels" | "validFrom" | "validUntil">>(
  marks: readonly T[], channel: Channel, at: string,
): T[] {
  const time = Date.parse(at);
  return marks.filter((mark) =>
    mark.channels.includes(channel) && Date.parse(mark.validFrom) <= time && time <= Date.parse(mark.validUntil));
}
