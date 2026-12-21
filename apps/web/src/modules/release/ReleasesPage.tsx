// Owner: M4 (Ownership.md). SCR-15 Releases (FR-REL-01, 02, 03, 07): approved versions with their seven
// release gates, Release (or Try release to see the server refuse a blocked one) and Admin reject.
import type { ReleaseCandidateItem } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { PackageCheck, Rocket, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { VersionStatusBadge } from "../../components/badges";
import { DecisionDialog } from "../../components/DecisionDialog";
import { ConfirmDialog, useToast } from "../../components/feedback";
import { ReleaseGateChecklist } from "../../components/records";
import { Blocked, Button, EmptyState, LoadingBlock, Mono, PageHeader } from "../../components/ui";
import { api } from "../../data/client";
import { idempotencyKey, useInvalidate } from "../../data/invalidate";
import { CONFIRM, EMPTY, GATE_MESSAGES } from "../../lib/copy";
import { sgtDateTime } from "../../lib/format";
import { hasRoleAnywhere } from "../../lib/permissions";

function CandidateCard({ c }: { c: ReleaseCandidateItem }) {
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidate();
  const [dialog, setDialog] = useState<"release" | "reject" | null>(null);
  const key = useRef(idempotencyKey());
  const release = useMutation({
    mutationFn: () => api.releaseVersion(c.versionId, key.current),
    onSuccess: async (r) => {
      await invalidate();
      toast(`${c.displayRef} released as ${r.displayId}. The export is ready.`);
      void navigate(`/releases/${r.id}`);
    },
    // A refusal changes the gates (and writes a blocked row): show them fresh behind the dialog.
    onError: () => void invalidate(["release"]),
  });
  const reject = useMutation({
    mutationFn: (comment?: string) => api.submitDecision(c.versionId, { kind: "reject", expectedStatus: "approved", idempotencyKey: key.current, comment }),
    onSuccess: async (d) => {
      await invalidate();
      setDialog(null);
      toast(`${c.displayRef} rejected (${d.displayId}). The Maker is told.`);
    },
  });
  const isAdmin = (me.campaignRoles[c.campaignId] ?? []).includes("admin");
  const gate7 = c.gates.find((g) => g.gate === 7);
  const sod = gate7 && !gate7.passed ? (gate7.failureMessage ?? GATE_MESSAGES[7]()) : null;
  const failing = c.gates.filter((g) => !g.passed);
  const releaseReason = !isAdmin ? "Only a campaign Admin can release" : sod;
  const rejectReason = !isAdmin
    ? "Only a campaign Admin can reject"
    : (gate7 && !gate7.passed && gate7.failureMessage?.toLowerCase().includes("prepared") ? gate7.failureMessage : null);
  const open = (d: "release" | "reject") => {
    key.current = idempotencyKey();
    release.reset();
    reject.reset();
    setDialog(d);
  };

  return (
    <li className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-h3">
            <span className="font-mono">{c.displayRef}</span>
            <span className="font-normal text-ink-2">{c.assetName}</span>
            <VersionStatusBadge status="approved" isSuperseded={c.isSuperseded} />
          </h2>
          <p className="mt-1 text-sm text-muted">
            {c.campaignName} · {c.channel} · {c.approvalDisplayId} by {c.approvingCheckerName} · {sgtDateTime(c.approvedAt, false)}
          </p>
          <div className="mt-2">
            <ReleaseGateChecklist gates={c.gates} compact />
          </div>
          {failing.length > 0 && (
            <ul className="mt-2 flex flex-col gap-0.5 text-sm text-fail-text" aria-label="Failing gates">
              {failing.map((g) => (
                <li key={g.gate}>
                  Gate {g.gate} blocked: {g.failureMessage}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-start gap-2 lg:justify-end">
          <Blocked reason={rejectReason}>
            <Button variant="secondary" className="text-fail-text" icon={<Undo2 className="size-4" aria-hidden />} disabled={Boolean(rejectReason)} onClick={() => open("reject")}>
              Reject approved
            </Button>
          </Blocked>
          <Blocked reason={releaseReason}>
            <Button variant={c.canRelease ? "primary" : "secondary"} icon={<Rocket className="size-4" aria-hidden />} disabled={Boolean(releaseReason)} onClick={() => open("release")}>
              {c.canRelease ? "Release" : "Try release"}
            </Button>
          </Blocked>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === "release"}
        title={`Release ${c.displayRef}`}
        body={CONFIRM.release(c.displayRef)}
        confirmLabel={c.canRelease ? "Release" : "Try release"}
        isSubmitting={release.isPending}
        error={release.error}
        onConfirm={() => release.mutate()}
        onCancel={() => setDialog(null)}
      >
        {!c.canRelease && <p className="text-sm text-review-text">Some gates fail now; the server checks all seven again and refuses if any still fails.</p>}
      </ConfirmDialog>
      {dialog === "reject" && (
        <DecisionDialog
          open
          mode="reject"
          adminReject
          displayRef={c.displayRef}
          isSubmitting={reject.isPending}
          error={reject.error}
          onSubmit={(p) => reject.mutate(p.comment)}
          onClose={() => setDialog(null)}
          onReload={() => {
            setDialog(null);
            void invalidate(["release"]);
          }}
        />
      )}
    </li>
  );
}

/** Released list (SCR-15): the way back to a release after the release moment (bug report item 2). */
function ReleasedList() {
  const q = useQuery({ queryKey: ["release", "released"], queryFn: () => api.listReleases() });
  return (
    <section aria-labelledby="released-heading" className="mt-8">
      <h2 id="released-heading" className="mb-3 text-lg font-semibold text-ink">
        Released
      </h2>
      {q.isPending ? (
        <LoadingBlock rows={2} />
      ) : q.error ? (
        <QueryError error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <p className="text-sm text-muted">Nothing released yet.</p>
      ) : (
        <ul className="divide-y divide-matte rounded-lg border border-line bg-surface">
          {q.data.map((r) => (
            <li key={r.id}>
              <Link to={`/releases/${r.id}`} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-canvas">
                <Mono className="font-semibold text-ink">{r.displayId}</Mono>
                <span className="text-ink-2">
                  <span className="font-mono">
                    {r.assetDisplayId} v{r.versionNo}
                  </span>{" "}
                  {r.assetName}
                </span>
                <span className="text-sm text-muted">{r.campaignName}</span>
                <span className="ml-auto text-sm text-muted">
                  Released by {r.releasedByName} · {sgtDateTime(r.releasedAt, false)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ReleasesPage() {
  const me = useMe();
  const q = useQuery({ queryKey: ["release", "candidates"], queryFn: () => api.listReleaseCandidates() });
  if (!hasRoleAnywhere(me, "admin")) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={5} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const ready = q.data.filter((c) => c.canRelease).length;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow="Release desk" title="Releases — approved versions" subtitle={`${q.data.length} approved · ${ready} ready to release. Release checks all seven gates again on the server.`} />
      {q.data.length === 0 ? (
        <EmptyState icon={<PackageCheck className="size-8" aria-hidden />} title="Nothing to release" body={EMPTY.releases} />
      ) : (
        <ul className="flex flex-col gap-3">
          {q.data.map((c) => (
            <CandidateCard key={c.versionId} c={c} />
          ))}
        </ul>
      )}
      <ReleasedList />
    </div>
  );
}
