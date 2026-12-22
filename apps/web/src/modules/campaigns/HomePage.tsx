// Owner: M5 (Ownership.md). SCR-04 Home — my campaigns and my work (FR-CAMP-01, FR-CAMP-05).
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { ArrowRight, FolderOpen, Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { QueryError } from "../../app/errors";
import { useFlag } from "../../app/flags-context";
import { useMe } from "../../app/session";
import { BandBadge, CampaignStatusBadge, EscalatedChip, RoleChips, VersionStatusBadge } from "../../components/badges";
import { ErrorBanner, Modal, useToast } from "../../components/feedback";
import { Button, Card, Checkbox, EmptyState, Field, Input, LoadingBlock, Select, Skeleton } from "../../components/ui";
import { api } from "../../data/client";
import { useInvalidate } from "../../data/invalidate";
import { EMPTY } from "../../lib/copy";
import { age, endOfSgtDay, sgtDate, toDateInput } from "../../lib/format";
import { hasRoleAnywhere, isOrgAdmin } from "../../lib/permissions";
import { can } from "../roles/permissions";

interface WorkItem {
  key: string;
  ref: string;
  label: React.ReactNode;
  hint: string;
  to: string;
  since?: string;
}

function useMyWork() {
  const me = useMe();
  const reviewOn = useFlag("review.enabled");
  const releaseOn = useFlag("release.enabled");
  const campaignsOn = useFlag("campaigns.enabled");
  const checker = hasRoleAnywhere(me, "checker") && reviewOn;
  const admin = hasRoleAnywhere(me, "admin");
  const maker = hasRoleAnywhere(me, "maker") && campaignsOn;
  const queue = useQuery({ queryKey: ["review", "queue", {}], queryFn: () => api.listReviewQueue(), enabled: checker });
  const releases = useQuery({ queryKey: ["release", "candidates"], queryFn: () => api.listReleaseCandidates(), enabled: admin && releaseOn });
  const escalations = useQuery({ queryKey: ["review", "escalations"], queryFn: () => api.listEscalations(), enabled: admin && reviewOn });
  const campaigns = useQuery({ queryKey: ["campaigns", "list"], queryFn: () => api.listCampaigns(), enabled: maker });
  const makerCampaigns = (campaigns.data ?? []).filter((c) => me.campaignRoles[c.id]?.includes("maker") && c.status !== "archived");
  const overviews = useQueries({
    queries: maker ? makerCampaigns.map((c) => ({ queryKey: ["campaigns", "overview", c.id, {}], queryFn: () => api.getCampaignOverview(c.id) })) : [],
  });

  const items: WorkItem[] = [];
  for (const o of overviews)
    for (const a of o.data?.assets ?? []) {
      if (a.preparerId !== me.user.id || !a.latestVersionId) continue;
      const base = `/campaigns/${o.data!.campaign.id}/assets/${a.assetId}`;
      if (a.latestStatus === "draft")
        items.push({ key: a.latestVersionId, ref: `${a.displayId} v${a.latestVersionNo}`, label: <VersionStatusBadge status="draft" />, hint: "Finish the record and submit", to: `${base}/versions/${a.latestVersionId}/draft`, since: a.lastChangedAt });
      if (a.latestStatus === "scoring_failed")
        items.push({ key: a.latestVersionId, ref: `${a.displayId} v${a.latestVersionNo}`, label: <VersionStatusBadge status="scoring_failed" />, hint: "Retry the failed checks", to: `${base}/versions/${a.latestVersionId}`, since: a.lastChangedAt });
      if (a.latestStatus === "rejected")
        items.push({ key: a.latestVersionId, ref: `${a.displayId} v${a.latestVersionNo}`, label: <VersionStatusBadge status="rejected" />, hint: "Upload a new version", to: base, since: a.lastChangedAt });
    }
  for (const q of queue.data ?? [])
    items.push({
      key: q.versionId,
      ref: q.displayRef,
      label: (
        <span className="flex gap-1">
          <BandBadge band={q.overallBand} />
          {q.escalated && <EscalatedChip />}
        </span>
      ),
      hint: `Needs Checker decision · ${q.campaignName}${q.reviewDeadline ? ` · deadline ${sgtDate(q.reviewDeadline)}` : ""}`,
      to: `/campaigns/${q.campaignId}/assets/${q.assetId}/versions/${q.versionId}/review`,
      since: q.inReviewSince,
    });
  for (const e of escalations.data ?? [])
    items.push({ key: `esc-${e.versionId}`, ref: e.displayRef, label: <EscalatedChip />, hint: `Escalated by ${e.escalatedByName} · resolve as Admin`, to: "/escalations", since: e.escalatedAt });
  for (const r of (releases.data ?? []).filter((x) => x.canRelease))
    items.push({ key: `rel-${r.versionId}`, ref: r.displayRef, label: <VersionStatusBadge status="approved" />, hint: `Ready to release · ${r.campaignName}`, to: "/releases", since: r.approvedAt });

  const loading = campaigns.isLoading || queue.isLoading || escalations.isLoading || releases.isLoading || overviews.some((o) => o.isLoading);
  return { items, loading };
}

function CreateCampaignDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const users = useQuery({ queryKey: ["admin", "users"], queryFn: () => api.listUsers(), enabled: open });
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const toast = useToast();
  const today = toDateInput(new Date().toISOString());
  const schema = z
    .object({
      name: z.string().trim().min(1, "Enter a campaign name.").max(120),
      ownerId: z.string().min(1, "Choose an owner."),
      reviewDeadline: z.string().optional(),
      endsAt: z.string().min(1, "Choose the end date.").refine((d) => d >= today, "The end date cannot be in the past."),
    })
    .refine((v) => !v.reviewDeadline || v.reviewDeadline <= v.endsAt, { path: ["reviewDeadline"], message: "The review deadline must be on or before the end date." });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { name: "", ownerId: "", reviewDeadline: "", endsAt: "" } });
  const create = useMutation({
    mutationFn: (v: z.infer<typeof schema>) =>
      api.createCampaign({ name: v.name, ownerId: v.ownerId, reviewDeadline: v.reviewDeadline ? endOfSgtDay(v.reviewDeadline) : null, endsAt: endOfSgtDay(v.endsAt) }),
    onSuccess: async (c) => {
      await invalidate(["campaigns", "auth"]);
      toast(`Campaign ${c.name} created`);
      onOpenChange(false);
      void navigate(`/campaigns/${c.id}`);
    },
  });
  const e = form.formState.errors;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Create campaign"
      description="The owner becomes the campaign's Admin. Map a rule pack per channel in Settings before the first submission."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" loading={create.isPending} onClick={form.handleSubmit((v) => create.mutate(v))}>
            Create campaign
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={form.handleSubmit((v) => create.mutate(v))}>
        {create.error && <ErrorBanner error={create.error} />}
        <Field label="Name" htmlFor="c-name" error={e.name?.message} required>
          <Input id="c-name" autoFocus {...form.register("name")} aria-invalid={Boolean(e.name)} />
        </Field>
        <Field label="Owner (becomes campaign Admin)" htmlFor="c-owner" error={e.ownerId?.message} required>
          <Select id="c-owner" {...form.register("ownerId")} aria-invalid={Boolean(e.ownerId)}>
            <option value="">Choose a person…</option>
            {(users.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName} · {u.email}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Review deadline (SGT)" htmlFor="c-deadline" error={e.reviewDeadline?.message}>
            <Input id="c-deadline" type="date" {...form.register("reviewDeadline")} />
          </Field>
          <Field label="End date (SGT)" htmlFor="c-end" error={e.endsAt?.message} hint="Release is blocked after this day." required>
            <Input id="c-end" type="date" min={today} {...form.register("endsAt")} aria-invalid={Boolean(e.endsAt)} />
          </Field>
        </div>
        <p className="text-xs text-muted">Market: SG</p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function HomePage() {
  const me = useMe();
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const campaignsEnabled = useFlag("campaigns.enabled");
  const campaigns = useQuery({ queryKey: ["campaigns", "list"], queryFn: () => api.listCampaigns(), enabled: campaignsEnabled });
  const visible = campaignsEnabled ? (campaigns.data ?? []).filter((c) => showArchived || c.status !== "archived") : [];
  const overviews = useQueries({ queries: visible.map((c) => ({ queryKey: ["campaigns", "overview", c.id, {}], queryFn: () => api.getCampaignOverview(c.id) })) });
  const work = useMyWork();
  const archivedCount = (campaigns.data ?? []).filter((c) => c.status === "archived").length;
  const activeCount = (campaigns.data ?? []).filter((c) => c.status === "active").length;
  const inReview = overviews.reduce((n, o) => n + (o.data?.counts.inReview ?? 0), 0);
  const stats: [string, number | null][] = [
    ["waiting for you", work.loading ? null : work.items.length],
    ["active campaigns", campaigns.isPending ? null : activeCount],
    ["versions in review", overviews.some((o) => o.isPending) ? null : inReview],
  ];

  return (
    <div>
      <section aria-labelledby="home-title" className="hero-panel mb-8 grid gap-8 overflow-hidden rounded-xl px-8 py-9 md:px-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
        <div>
          <p className="eyebrow text-hero-accent">Compliance workspace · Market SG</p>
          <h1 id="home-title" className="mt-3 text-[40px] leading-[44px] font-medium tracking-[-0.025em]">
            Welcome back, <span className="text-hero-accent">{me.user.displayName.split(" ")[0]}</span>
          </h1>
          <p className="mt-3 max-w-xl text-[16px] leading-6 text-hero-text/75">
            AI scores every version against the approved rule packs. A person always decides, and the history keeps every step.
          </p>
          {campaignsEnabled && can(me, "campaign.create") && (
            <Button
              className="mt-6 border-hero-text bg-hero-text text-hero hover:border-white hover:bg-white"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setCreating(true)}
            >
              Create campaign
            </Button>
          )}
        </div>
        <dl className="grid grid-cols-3 gap-4 border-t border-hero-text/15 pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
          {(campaignsEnabled ? stats : stats.slice(0, 1)).map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="mt-1 text-sm text-hero-text/70">{label}</dt>
              <dd className="text-[40px] leading-[44px] font-medium tracking-[-0.02em] tabular">{value ?? "–"}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        {campaignsEnabled && <section aria-labelledby="my-campaigns">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="eyebrow">Your campaigns</p>
              <h2 id="my-campaigns">My campaigns</h2>
            </div>
            {archivedCount > 0 && <Checkbox label={`Show archived (${archivedCount})`} checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />}
          </div>
          {campaigns.isPending ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-36" />
              ))}
            </div>
          ) : campaigns.error ? (
            <QueryError error={campaigns.error} onRetry={() => void campaigns.refetch()} />
          ) : visible.length === 0 ? (
            <EmptyState icon={<FolderOpen className="size-8" aria-hidden />} title="No campaigns" body={EMPTY.campaigns} />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {visible.map((c, i) => {
                const o = overviews[i]?.data;
                return (
                  <li key={c.id}>
                    <Link to={`/campaigns/${c.id}`} className="card-elevated block h-full rounded-lg border border-line bg-surface p-5 text-ink no-underline transition-colors duration-[120ms] hover:border-ink-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-h3">{c.name}</p>
                        <CampaignStatusBadge status={c.status} />
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        Ends {sgtDate(c.endsAt)} · Owner {c.ownerName}
                      </p>
                      <div className="mt-2">
                        <RoleChips roles={me.campaignRoles[c.id] ?? []} orgAdmin={isOrgAdmin(me) && !(me.campaignRoles[c.id]?.length)} />
                      </div>
                      {o ? (
                        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                          {[
                            ["In review", o.counts.inReview],
                            ["Approved", o.counts.approved],
                            ["Released", o.counts.released],
                          ].map(([k, v]) => (
                            <div key={k} className="flex flex-col-reverse rounded-md bg-canvas py-2.5">
                              <dt className="text-xs text-muted">{k}</dt>
                              <dd className="text-[22px] leading-7 font-medium tabular">{v}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <Skeleton className="mt-3 h-12" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>}

        <aside aria-labelledby="my-work">
          <Card eyebrow="Your queue" title={<h2 id="my-work" className="text-h3">Waiting for you</h2>} padded={false}>
            {work.loading ? (
              <div className="p-4">
                <LoadingBlock rows={3} />
              </div>
            ) : work.items.length === 0 ? (
              <p className="p-4 text-sm text-muted">Nothing needs your action right now.</p>
            ) : (
              <ul className="divide-y divide-line">
                {work.items.slice(0, 12).map((w) => (
                  <li key={w.key}>
                    <Link to={w.to} className="group flex items-center gap-3 px-5 py-3 text-ink no-underline hover:bg-canvas">
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold">{w.ref}</span>
                          {w.label}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {w.hint}
                          {w.since && ` · ${age(w.since)} ago`}
                        </span>
                      </span>
                      <ArrowRight className="size-4 shrink-0 text-faint transition-transform duration-[120ms] group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>
      {creating && <CreateCampaignDialog open={creating} onOpenChange={setCreating} />}
    </div>
  );
}
