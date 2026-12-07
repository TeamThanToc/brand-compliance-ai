// Owner: Leader (Ownership.md). Bands, statuses and flags: always tint + border + icon + text label,
// never colour alone (UX-UI.md §6.2.4, NFR-A11Y-02).
import type { Band, CampaignStatus, GuidelineStatus, Role, RulePackStatus, RuleStatus, RunStatus, VersionStatus } from "@bcai/contracts";
import {
  Archive,
  BadgeCheck,
  Ban,
  Check,
  CircleCheck,
  CircleMinus,
  CirclePause,
  CirclePlay,
  CircleX,
  ClipboardCheck,
  Clock,
  Eye,
  FilePen,
  Flag,
  LoaderCircle,
  Lock,
  OctagonExclamationPoint,
  Repeat,
  RotateCcwClock,
  ShieldExclamationPoint,
  Trash,
  TriangleExclamationPoint,
  type LucideIcon,
} from "lucide-react";
import {
  BAND_LABEL,
  CAMPAIGN_STATUS_LABEL,
  GUIDELINE_STATUS_LABEL,
  PACK_STATUS_LABEL,
  ROLE_LABEL,
  RULE_STATUS_LABEL,
  RUN_STATUS_LABEL,
  VERSION_STATUS_LABEL,
} from "../lib/copy";
import { cx } from "./ui";

type Tone = "pass" | "review" | "fail" | "na" | "info" | "esc" | "muted";

const TONE: Record<Tone, string> = {
  pass: "bg-pass-bg text-pass-text border-pass-border",
  review: "bg-review-bg text-review-text border-review-border",
  fail: "bg-fail-bg text-fail-text border-fail-border",
  na: "bg-na-bg text-na-text border-na-border",
  info: "bg-info-bg text-info-text border-info-border",
  esc: "bg-esc-bg text-esc-text border-esc-border",
  muted: "bg-surface text-muted border-[#cdc8b9]",
};

export function Pill({ tone, icon: Icon, label, size = "sm", spin, srPrefix, className }: { tone: Tone; icon: LucideIcon; label: string; size?: "sm" | "md"; spin?: boolean; srPrefix?: string; className?: string }) {
  return (
    <span
      className={cx(
        // Status "stamp" (UX-UI.md §6.2.2, ADR-061): uppercase, tracked, 1.5 px coloured border.
        "inline-flex shrink-0 items-center gap-1 rounded-sm border-[1.5px] font-semibold tracking-[0.06em] whitespace-nowrap uppercase",
        size === "sm" ? "px-1.5 py-[1px] text-[11px] leading-4" : "px-2.5 py-1 text-xs",
        TONE[tone],
        className,
      )}
    >
      <Icon className={cx(size === "sm" ? "size-3.5" : "size-4", spin && "animate-spin")} aria-hidden />
      {srPrefix && <span className="sr-only">{srPrefix} </span>}
      {label}
    </span>
  );
}

const BAND: Record<Band, [Tone, LucideIcon]> = {
  pass: ["pass", CircleCheck],
  review: ["review", TriangleExclamationPoint],
  fail: ["fail", CircleX],
  na: ["na", CircleMinus],
};

export function BandBadge({ band, size = "sm", isOverride }: { band: Band | null | undefined; size?: "sm" | "md"; isOverride?: boolean }) {
  if (!band) return <span className="text-xs text-faint">—</span>;
  const [tone, icon] = BAND[band];
  return (
    <Pill
      tone={tone}
      icon={icon}
      size={size}
      label={isOverride ? `${BAND_LABEL[band]} (Overridden)` : BAND_LABEL[band]}
      srPrefix={isOverride ? "Effective band" : "Band"}
    />
  );
}

const VERSION: Record<VersionStatus, [Tone, LucideIcon]> = {
  draft: ["muted", FilePen],
  discarded: ["muted", Trash],
  scoring: ["info", LoaderCircle],
  scoring_failed: ["fail", OctagonExclamationPoint],
  in_review: ["info", Eye],
  approved: ["pass", BadgeCheck],
  rejected: ["fail", Ban],
  released: ["pass", Lock],
};

export function VersionStatusBadge({ status, isSuperseded, size }: { status: VersionStatus | null | undefined; isSuperseded?: boolean; size?: "sm" | "md" }) {
  if (!status) return <span className="text-xs text-faint">No version</span>;
  const [tone, icon] = VERSION[status];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Pill tone={tone} icon={icon} label={VERSION_STATUS_LABEL[status]} size={size} spin={status === "scoring"} srPrefix="Status" />
      {isSuperseded && <SupersededChip size={size} />}
    </span>
  );
}

export const SupersededChip = ({ size }: { size?: "sm" | "md" }) => <Pill tone="review" icon={RotateCcwClock} label="Superseded" size={size} />;
export const EscalatedChip = ({ size }: { size?: "sm" | "md" }) => <Pill tone="esc" icon={Flag} label="Escalated" size={size} />;
export const ManualCheckChip = () => <Pill tone="review" icon={ClipboardCheck} label="Manual check" />;
export const InjectionChip = () => <Pill tone="esc" icon={ShieldExclamationPoint} label="Suspected injection" />;
export const ReusedChip = () => <Pill tone="muted" icon={Repeat} label="Reused result" />;

const RUN: Record<RunStatus, [Tone, LucideIcon]> = {
  pending: ["na", Clock],
  running: ["info", LoaderCircle],
  succeeded: ["pass", Check],
  failed: ["fail", CircleX],
  na: ["na", CircleMinus],
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const [tone, icon] = RUN[status];
  return <Pill tone={tone} icon={icon} label={RUN_STATUS_LABEL[status]} spin={status === "running"} srPrefix="Run" />;
}

const CAMPAIGN: Record<CampaignStatus, [Tone, LucideIcon]> = { active: ["pass", CirclePlay], locked: ["review", CirclePause], archived: ["na", Archive] };

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const [tone, icon] = CAMPAIGN[status];
  return <Pill tone={tone} icon={icon} label={CAMPAIGN_STATUS_LABEL[status]} srPrefix="Campaign" />;
}

const PACK: Record<RulePackStatus, [Tone, LucideIcon]> = { draft: ["muted", FilePen], published: ["pass", BadgeCheck], revoked: ["fail", Ban] };

export function PackStatusBadge({ status }: { status: RulePackStatus }) {
  const [tone, icon] = PACK[status];
  return <Pill tone={tone} icon={icon} label={PACK_STATUS_LABEL[status]} srPrefix="Pack" />;
}

const RULE: Record<RuleStatus, [Tone, LucideIcon]> = { draft: ["muted", FilePen], approved: ["pass", BadgeCheck], retired: ["na", Archive] };

export function RuleStatusBadge({ status }: { status: RuleStatus }) {
  const [tone, icon] = RULE[status];
  return <Pill tone={tone} icon={icon} label={RULE_STATUS_LABEL[status]} srPrefix="Rule" />;
}

const GUIDELINE: Record<GuidelineStatus, [Tone, LucideIcon]> = {
  pending: ["na", Clock],
  extracting: ["info", LoaderCircle],
  in_review: ["review", Eye],
  approved: ["pass", BadgeCheck],
  failed: ["fail", CircleX],
};

export function GuidelineStatusBadge({ status }: { status: GuidelineStatus }) {
  const [tone, icon] = GUIDELINE[status];
  return <Pill tone={tone} icon={icon} label={GUIDELINE_STATUS_LABEL[status]} spin={status === "extracting"} srPrefix="Guideline" />;
}

export function RoleChips({ roles, orgAdmin }: { roles: Role[]; orgAdmin?: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {orgAdmin && <span className="rounded-full bg-esc-bg px-2.5 py-0.5 text-xs font-medium text-esc-text">{ROLE_LABEL.org_admin}</span>}
      {roles.map((r) => (
        <span key={r} className="inline-flex items-center gap-1.5 rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-ink-2">
          <span aria-hidden className="size-1.5 rounded-full bg-ink-2/60" />
          {ROLE_LABEL[r]}
        </span>
      ))}
    </span>
  );
}
