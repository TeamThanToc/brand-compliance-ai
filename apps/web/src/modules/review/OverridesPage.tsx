// Owner: M3 (Ownership.md). SCR-23 Override-rate analytics (FR-REVIEW-09): how often Checkers override each
// check, by prompt and pack version, and the most overridden rules. CSS bars beside exact numbers (ADR-046).
import type { OverrideRateRow } from "@bcai/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { ChartColumn } from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { DataTable } from "../../components/DataTable";
import { useToast } from "../../components/feedback";
import { Card, EmptyState, Field, LoadingBlock, PageHeader, Select } from "../../components/ui";
import { api } from "../../data/client";
import { toApiError } from "../../data/errors";
import { CHECK_LABEL, CHECK_NO, EMPTY } from "../../lib/copy";
import { can, isOrgAdmin } from "../../lib/permissions";

const col = createColumnHelper<OverrideRateRow>();

const columns = [
  col.accessor("checkType", {
    header: "Check / prompt / pack",
    cell: (c) => (
      <span>
        Check {CHECK_NO[c.getValue()]} {CHECK_LABEL[c.getValue()]} · <span className="font-mono text-xs">{c.row.original.promptVersion}</span> ·{" "}
        <span className="font-mono text-xs">
          {c.row.original.packCode}@{c.row.original.packVersion}
        </span>
      </span>
    ),
  }),
  col.accessor("reviewedCount", { header: "Reviewed", cell: (c) => <span className="tabular">{c.getValue()}</span> }),
  col.accessor("overrideCount", { header: "Overrides", cell: (c) => <span className="tabular">{c.getValue()}</span> }),
  col.accessor("overrideRatePercent", {
    header: "Rate",
    cell: (c) => (
      <span className="flex items-center gap-2">
        <span className="w-14 text-right font-semibold tabular">{c.getValue().toFixed(1)}%</span>
        <span className="h-2 w-28 overflow-hidden rounded-full bg-subtle" aria-hidden>
          <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, c.getValue())}%` }} />
        </span>
      </span>
    ),
  }),
];

export function OverridesPage() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [campaignId, setCampaignId] = useState("");
  const [days, setDays] = useState(30);
  const allowed = isOrgAdmin(me) || Object.keys(me.campaignRoles).some((c) => can(me, "overrides.view", c));
  const campaigns = useQuery({ queryKey: ["campaigns", "list"], queryFn: () => api.listCampaigns(), enabled: allowed });
  const filters = { campaignId: campaignId || undefined, days };
  const q = useQuery({ queryKey: ["review", "overrides", filters], queryFn: () => api.getOverrideRateAnalytics(filters), enabled: allowed, placeholderData: (p) => p });

  if (!allowed) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={6} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const visible = (campaigns.data ?? []).filter((c) => isOrgAdmin(me) || me.campaignRoles[c.id]?.includes("admin"));

  // Decision references carry the version only; its page needs the asset, so look it up on click.
  const openDecision = async (versionId: string, decisionId: string) => {
    try {
      const d = await qc.fetchQuery({ queryKey: ["review", "version", versionId], queryFn: () => api.getVersionDetail(versionId) });
      void navigate(`/campaigns/${d.campaign.id}/assets/${d.asset.id}/versions/${versionId}/review?decision=${encodeURIComponent(decisionId)}`);
    } catch (e) {
      toast(toApiError(e).message, "error");
    }
  };

  return (
    <div>
      <PageHeader eyebrow="Analytics" title="Override-rate analytics" subtitle="A high rate can mean prompt drift; a very low one can mean rubber-stamping." />
      <div className="mb-3 flex flex-wrap items-end gap-3" role="search">
        <Field label="Campaign" htmlFor="o-campaign">
          <Select id="o-campaign" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">All my campaigns</option>
            {visible.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Period" htmlFor="o-days">
          <Select id="o-days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </Select>
        </Field>
      </div>

      {q.data.rows.length === 0 ? (
        <EmptyState icon={<ChartColumn className="size-8" aria-hidden />} title="No data" body={EMPTY.analytics} />
      ) : (
        <div className="flex flex-col gap-5">
          <DataTable data={q.data.rows} columns={columns} caption="Override rate by check, prompt version and rule pack" />
          <Card title="Most overridden rules">
            {q.data.topRules.length === 0 ? (
              <p className="text-muted">No overrides in this period.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {q.data.topRules.map((r) => (
                  <li key={r.ruleCode}>
                    <p>
                      <span className="font-mono text-xs font-semibold">{r.ruleCode}</span> <span className="text-ink-2">{r.ruleTitle}</span>{" "}
                      <span className="text-sm text-muted">
                        ({r.overrideCount} {r.overrideCount === 1 ? "override" : "overrides"})
                      </span>
                    </p>
                    <ul className="mt-1 flex flex-wrap gap-2">
                      {r.decisionRefs.map((ref) => (
                        <li key={ref.decisionId}>
                          <button type="button" className="rounded-full border border-line bg-subtle px-2 py-0.5 text-xs hover:bg-info-bg" onClick={() => void openDecision(ref.versionId, ref.decisionId)}>
                            <span className="font-mono">{ref.displayId}</span> ({ref.displayRef})
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
