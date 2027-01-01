// Owner: M6 (Ownership.md). SCR-24 AI usage & system health (FR-OPS-01, FR-OPS-03, FR-SCORE-11) and SCR-25
// Users & password-reset links (FR-AUTH-04). Org admins only.
import type { AiUsageDay, RunErrorCode, User } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { CircleCheck, CircleX, Gauge, HeartPulse, KeyRound, TriangleExclamationPoint } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { Pill } from "../../components/badges";
import { DataTable } from "../../components/DataTable";
import { ConfirmDialog, ErrorBanner } from "../../components/feedback";
import { CopyableLinkField } from "../../components/records";
import { Button, Card, LoadingBlock, Mono, Notice, PageHeader } from "../../components/ui";
import { backgroundRefresh } from "../../data/background-refresh";
import { api } from "../../data/client";
import { CONFIRM, NOTICES, ROLE_LABEL, RUN_ERROR_MESSAGES } from "../../lib/copy";
import { sgtDate, sgtDateTime } from "../../lib/format";
import { isOrgAdmin } from "../../lib/permissions";

// ------------------------------------------------------------------ SCR-24

const formatLatency = (seconds: number) => seconds > 0 ? seconds.toFixed(1) : "—";
const dayCol = createColumnHelper<AiUsageDay>();
const dayColumns = [
  dayCol.accessor("day", { header: "Day (UTC)", cell: (c) => <span className="tabular">{c.getValue()}</span> }),
  dayCol.accessor("calls", { header: "Calls", cell: (c) => <span className="tabular">{c.getValue()}/{c.row.original.dailyCap}</span> }),
  dayCol.accessor("failures", { header: "Failures", cell: (c) => <span className="tabular">{c.getValue()}</span> }),
  dayCol.accessor("avgLatencySeconds", { header: "Avg s", cell: (c) => <span className="tabular">{formatLatency(c.getValue())}</span> }),
  dayCol.accessor("p95LatencySeconds", { header: "p95 s", cell: (c) => <span className="tabular">{formatLatency(c.getValue())}</span> }),
  dayCol.accessor("inputTokens", { header: "Tokens in / out", cell: (c) => <span className="tabular">{c.getValue().toLocaleString("en")} / {c.row.original.outputTokens.toLocaleString("en")}</span> }),
  dayCol.accessor("modelId", { header: "Model", cell: (c) => <Mono>{c.row.original.provider} · {c.getValue()}</Mono> }),
];

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-display tabular">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  );
}

export function AiUsagePage() {
  const me = useMe();
  const q = useQuery({ queryKey: ["admin", "ai-usage"], queryFn: () => api.getAiUsageStatus(), ...backgroundRefresh });
  // Deep health runs only on an explicit click, never on a timer (ADR-035).
  const health = useMutation({ mutationFn: () => api.runDeepHealthCheck() });
  if (!isOrgAdmin(me)) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={6} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const t = q.data.today;
  const pct = Math.min(100, Math.round((t.calls / t.dailyCap) * 100));
  const failures = Object.entries(t.failuresByCode).filter(([, n]) => (n ?? 0) > 0) as [RunErrorCode, number][];
  const h = health.data;

  return (
    <div>
      <PageHeader eyebrow="Operations" title="AI usage & system health" subtitle={`Today (${t.day} UTC) on ${t.provider} · ${t.modelId}`} />
      {q.data.quotaReached && (
        <Notice tone="fail" icon={<TriangleExclamationPoint className="size-5" aria-hidden />} className="mb-4" role="alert">
          {NOTICES.quotaReached(t.calls, t.dailyCap)}
        </Notice>
      )}
      <Card className="mb-4" title="Daily AI calls">
        <div
          role="progressbar"
          aria-label="Daily AI calls"
          aria-valuemin={0}
          aria-valuemax={t.dailyCap}
          aria-valuenow={Math.min(t.calls, t.dailyCap)}
          aria-valuetext={`${t.calls} of ${t.dailyCap} daily calls used`}
          className="h-3 overflow-hidden rounded-full bg-subtle"
        >
          <div className={pct >= 100 ? "h-full bg-fail-border" : pct >= 80 ? "h-full bg-review-border" : "h-full bg-brand"} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-sm tabular text-ink-2">
          {t.calls} / {t.dailyCap} calls ({pct}%) · app cap resets at midnight UTC
        </p>
      </Card>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Failures today" value={String(t.failures)} />
        <Stat label="Average scoring latency" value={t.avgLatencySeconds > 0 ? formatLatency(t.avgLatencySeconds) + " s" : "—"} />
        <Stat label="p95 scoring latency" value={t.p95LatencySeconds > 0 ? formatLatency(t.p95LatencySeconds) + " s" : "—"} />
        <Stat label="Tokens today" value={(t.inputTokens + t.outputTokens).toLocaleString("en")} sub={`${t.inputTokens.toLocaleString("en")} in · ${t.outputTokens.toLocaleString("en")} out`} />
      </div>
      {failures.length > 0 && (
        <Card className="mb-4" title="Failures by run error code">
          <ul className="flex flex-col gap-1.5 text-sm">
            {failures.map(([code, n]) => (
              <li key={code}>
                <Mono className="font-semibold">{code}</Mono> <span className="tabular">×{n}</span> — <span className="text-muted">{RUN_ERROR_MESSAGES[code]}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="mb-4">
        <DataTable data={q.data.last7Days} columns={dayColumns} caption="Last 7 days" compact />
      </div>
      <Card
        title="Deep health check"
        actions={
          <Button icon={<HeartPulse className="size-4" aria-hidden />} loading={health.isPending} onClick={() => health.mutate()}>
            Run deep health check
          </Button>
        }
      >
        {health.error ? <ErrorBanner error={health.error} /> : null}
        {!h && !health.error && <p className="text-muted">Checks the database, file storage and the AI provider once. It warms them up too.</p>}
        {h && (
          <div aria-live="polite">
            <p className="mb-2 text-sm text-muted">Checked {sgtDateTime(h.checkedAt)}</p>
            <ul className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  ["Database", h.checks.database.ok, h.checks.database.latencyMs],
                  ["File storage", h.checks.r2.ok, h.checks.r2.latencyMs],
                  [`AI provider (${h.checks.llmProvider.provider})`, h.checks.llmProvider.ok, h.checks.llmProvider.latencyMs],
                ] as const
              ).map(([label, ok, ms]) => (
                <li key={label} className="flex items-center gap-2 rounded-md border border-line px-3 py-2">
                  {ok ? <CircleCheck className="size-5 text-pass-border" aria-hidden /> : <CircleX className="size-5 text-fail-border" aria-hidden />}
                  <span className="flex-1">{label}</span>
                  <span className="text-sm tabular text-muted">
                    {ok ? "OK" : "Failed"} · {ms} ms
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ SCR-25

const userCol = createColumnHelper<User>();

export function UsersPage() {
  const me = useMe();
  const [target, setTarget] = useState<User | null>(null);
  const [issued, setIssued] = useState<{ user: User; resetUrl: string; expiresAt: string; emailStatus: "pending" | "sent" | "failed" | "none" } | null>(null);
  const q = useQuery({ queryKey: ["admin", "users"], queryFn: () => api.listUsers() });
  const issue = useMutation({
    mutationFn: (u: User) => api.issuePasswordResetLink(u.id),
    onSuccess: (r, u) => {
      setIssued({ user: u, ...r });
      setTarget(null);
    },
  });
  // Focus the link so keyboard users can copy it at once.
  useEffect(() => {
    if (issued) document.getElementById("copy-link")?.focus();
  }, [issued]);

  if (!isOrgAdmin(me)) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={6} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;

  const columns = [
    userCol.accessor("displayName", { header: "Name", cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
    userCol.accessor("email", { header: "Email", cell: (c) => <span className="break-all">{c.getValue()}</span> }),
    userCol.accessor("orgRole", { header: "Org role", cell: (c) => (c.getValue() === "org_admin" ? <Pill tone="info" icon={KeyRound} label={ROLE_LABEL.org_admin} /> : "Member") }),
    userCol.accessor("createdAt", { header: "Joined", cell: (c) => <span className="tabular text-muted">{sgtDate(c.getValue())}</span> }),
    userCol.display({
      id: "actions",
      header: "",
      cell: (c) => (
        <Button
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            issue.reset();
            setTarget(c.row.original);
          }}
        >
          Issue reset link
        </Button>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader eyebrow="Organisation" title="Users" subtitle="Password reset links are single-use and valid for 24 hours. They are shown here and emailed." />
      {issued && (
        <Card className="mb-4" title={`Reset link for ${issued.user.displayName}`}>
          <CopyableLinkField label="Password reset link" url={issued.resetUrl} expiresAt={issued.expiresAt} emailStatus={issued.emailStatus} />
        </Card>
      )}
      <DataTable data={q.data} columns={columns} caption="Users" />
      <ConfirmDialog
        open={Boolean(target)}
        title="Issue password reset link"
        body={target ? CONFIRM.issueReset(target.displayName) : ""}
        confirmLabel="Issue link"
        isSubmitting={issue.isPending}
        error={issue.error}
        onConfirm={() => target && issue.mutate(target)}
        onCancel={() => setTarget(null)}
      />
      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
        <Gauge className="size-3.5" aria-hidden /> Accounts are created by invitation from a campaign; this page only resets passwords.
      </p>
    </div>
  );
}
