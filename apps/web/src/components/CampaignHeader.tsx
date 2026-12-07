// Owner: Leader (Ownership.md). Campaign title block and tabs shared by SCR-05, SCR-06 and SCR-18
// (Overview · Settings · Activity; the last two for Admins and org admins).
import type { Campaign, SessionUser } from "@bcai/contracts";
import { NavLink } from "react-router";
import { can } from "../lib/permissions";
import { sgtDate } from "../lib/format";
import { CampaignStatusBadge } from "./badges";
import { PageHeader, cx, type Crumb } from "./ui";
import type { ReactNode } from "react";

export function CampaignHeader({ campaign, me, actions, crumbs, title }: { campaign: Campaign; me: SessionUser; actions?: ReactNode; crumbs?: Crumb[]; title?: ReactNode }) {
  const tabs = [
    { to: `/campaigns/${campaign.id}`, label: "Overview", show: true },
    { to: `/campaigns/${campaign.id}/settings`, label: "Settings", show: can(me, "campaign.manage", campaign.id) },
    { to: `/campaigns/${campaign.id}/activity`, label: "Activity", show: can(me, "activity.view", campaign.id) },
  ].filter((t) => t.show);
  return (
    <>
      <PageHeader
        crumbs={crumbs ?? [{ label: "Home", to: "/" }, { label: campaign.name }]}
        title={title ?? campaign.name}
        meta={
          <>
            <CampaignStatusBadge status={campaign.status} />
            <span className="text-sm text-muted">Owner: {campaign.ownerName}</span>
            <span className="text-sm text-muted">Review deadline: {sgtDate(campaign.reviewDeadline)}</span>
            <span className="text-sm text-muted">Ends: {sgtDate(campaign.endsAt)}</span>
            <span className="text-sm text-muted">Market: {campaign.market}</span>
          </>
        }
        actions={actions}
      />
      {tabs.length > 1 && (
        <nav aria-label="Campaign sections" className="mb-5 flex gap-1 border-b border-line">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end
              className={({ isActive }) =>
                cx("-mb-px border-b-2 px-3 py-2 text-body font-medium no-underline", isActive ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink")
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
      )}
    </>
  );
}
