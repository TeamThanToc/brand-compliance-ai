// Owner: M3 (Ownership.md). SCR-14 Escalations (FR-REVIEW-06): in_review versions escalated by a Checker;
// a campaign Admin who did not prepare the version answers and clears the flag.
import type { EscalationItem } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Flag, MessageSquareReply, ScanSearch } from "lucide-react";
import { useRef, useState } from "react";
import { Navigate } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { BandBadge, EscalatedChip } from "../../components/badges";
import { DecisionDialog } from "../../components/DecisionDialog";
import { useToast } from "../../components/feedback";
import { Blocked, Button, EmptyState, LinkButton, LoadingBlock, PageHeader, Skeleton } from "../../components/ui";
import { api } from "../../data/client";
import { idempotencyKey, useInvalidate } from "../../data/invalidate";
import { DISABLED, EMPTY } from "../../lib/copy";
import { sgtDateTime } from "../../lib/format";
import { hasRoleAnywhere } from "../../lib/permissions";

function EscalationCard({ item }: { item: EscalationItem }) {
  const me = useMe();
  const toast = useToast();
  const invalidate = useInvalidate();
  const [open, setOpen] = useState(false);
  const key = useRef(idempotencyKey());
  // The list item has no asset or preparer; the version detail gives both (link and separation of duties).
  const detail = useQuery({ queryKey: ["review", "version", item.versionId], queryFn: () => api.getVersionDetail(item.versionId) });
  const resolve = useMutation({
    mutationFn: (comment?: string) => api.submitDecision(item.versionId, { kind: "resolve_escalation", expectedStatus: "in_review", idempotencyKey: key.current, comment }),
    onSuccess: async (d) => {
      await invalidate();
      setOpen(false);
      toast(`Escalation on ${item.displayRef} resolved (${d.displayId}). The Checker is told.`);
    },
  });
  const d = detail.data;
  const isPreparer = d?.version.preparedBy === me.user.id;
  const isAdmin = (me.campaignRoles[item.campaignId] ?? []).includes("admin");
  const reason = isPreparer ? DISABLED.preparedThis : !isAdmin ? "Only a campaign Admin can resolve" : null;

  return (
    <li className="rounded-lg border border-esc-border bg-surface p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-h3">
            <span className="font-mono">{item.displayRef}</span>
            {d && <span className="font-normal text-ink-2">{d.asset.name}</span>}
            <EscalatedChip />
            {d && <BandBadge band={d.effectiveBands.overall} />}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {item.campaignName} · escalated by {item.escalatedByName} · {sgtDateTime(item.escalatedAt, false)}
            {d && ` · prepared by ${d.preparerName}`}
          </p>
          <blockquote className="mt-2 border-l-2 border-esc-border pl-3 text-plain">{item.comment}</blockquote>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row md:flex-col md:items-end">
          {d ? (
            <LinkButton size="sm" to={`/campaigns/${item.campaignId}/assets/${d.asset.id}/versions/${item.versionId}`} icon={<ScanSearch className="size-4" aria-hidden />}>
              Inspect version
            </LinkButton>
          ) : (
            <Skeleton className="h-8 w-32" />
          )}
          <Blocked reason={reason}>
            <Button
              size="sm"
              variant="primary"
              icon={<MessageSquareReply className="size-4" aria-hidden />}
              disabled={!d || Boolean(reason)}
              onClick={() => {
                key.current = idempotencyKey();
                resolve.reset();
                setOpen(true);
              }}
            >
              Resolve escalation
            </Button>
          </Blocked>
        </div>
      </div>
      {open && (
        <DecisionDialog
          open
          mode="resolve_escalation"
          displayRef={item.displayRef}
          isSubmitting={resolve.isPending}
          error={resolve.error}
          onSubmit={(p) => resolve.mutate(p.comment)}
          onClose={() => setOpen(false)}
          onReload={() => {
            setOpen(false);
            void invalidate(["review"]);
          }}
        />
      )}
    </li>
  );
}

export function EscalationsPage() {
  const me = useMe();
  const isAdmin = hasRoleAnywhere(me, "admin");
  const q = useQuery({ queryKey: ["review", "escalations"], queryFn: () => api.listEscalations(), enabled: isAdmin });
  if (!isAdmin) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={4} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Admin guidance" title={`Escalations (${q.data.length} open)`} subtitle="Checkers ask a campaign Admin for guidance here. Approve stays blocked until you resolve it." />
      {q.data.length === 0 ? (
        <EmptyState icon={<Flag className="size-8" aria-hidden />} title="All clear" body={EMPTY.escalations} />
      ) : (
        <ul className="flex flex-col gap-3">
          {q.data.map((i) => (
            <EscalationCard key={i.versionId} item={i} />
          ))}
        </ul>
      )}
    </div>
  );
}
