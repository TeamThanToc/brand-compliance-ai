// Owner: M6 (Ownership.md). SCR-21 Rule review (FR-RULE-04): each extracted rule beside its PDF page; the org
// admin corrects the text, classifies it (check, scope, channels, intents, severity, overridable, manual)
// and approves or retires it. Approved text is frozen.
import type { Channel, CheckType, Intent, Rule, RuleAppliesTo, RuleSeverity } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Archive, CircleCheck, Lock, Monitor, Save, TriangleExclamationPoint } from "lucide-react";
import { useState } from "react";
import { Navigate, useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { ArtworkViewer } from "../../components/ArtworkViewer";
import { GuidelineStatusBadge, RuleStatusBadge } from "../../components/badges";
import { ConfirmDialog, ErrorBanner, useToast } from "../../components/feedback";
import { Button, Card, Checkbox, EmptyState, Field, LoadingBlock, Notice, PageHeader, Select, Textarea, cx } from "../../components/ui";
import { api } from "../../data/client";
import { useInvalidate } from "../../data/invalidate";
import { CHANNEL_LABEL, CHECK_LABEL, CHECK_NO, INTENT_LABEL, NOTICES, SEVERITY_LABEL } from "../../lib/copy";
import { isOrgAdmin } from "../../lib/permissions";
import { useWideScreen } from "../../lib/useMediaQuery";
import { guidelineFileUrl } from "./api";

interface Classification {
  standardText: string;
  checkType: CheckType;
  appliesTo: RuleAppliesTo;
  channels: Channel[];
  intents: Intent[];
  severity: RuleSeverity;
  overridable: boolean;
  needsManual: boolean;
}

const classOf = (r: Rule): Classification => ({
  standardText: r.standardText,
  checkType: r.checkType,
  appliesTo: r.appliesTo,
  channels: r.channels,
  intents: r.intents,
  severity: r.severity,
  overridable: r.overridable,
  needsManual: r.needsManual,
});

const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));

function RuleEditor({ rule }: { rule: Rule }) {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [f, setF] = useState<Classification>(classOf(rule));
  const [retiring, setRetiring] = useState(false);
  const draft = rule.status === "draft";
  const dirty = JSON.stringify(f) !== JSON.stringify(classOf(rule));
  const { standardText, ...classification } = f;
  const save = useMutation({
    mutationFn: () => api.updateRuleDraft(rule.id, f.standardText === rule.standardText ? classification : f),
    onSuccess: async () => {
      await invalidate(["rules"]);
      toast(`${rule.code} draft saved.`);
    },
  });
  const approve = useMutation({
    mutationFn: async () => {
      if (standardText !== rule.standardText) await api.updateRuleDraft(rule.id, { standardText });
      return api.approveRule(rule.id, classification);
    },
    onSuccess: async () => {
      await invalidate(["rules"]);
      toast(`${rule.code} approved. Its standard text is now frozen.`);
    },
  });
  const retire = useMutation({
    mutationFn: () => api.retireRule(rule.id),
    onSuccess: async () => {
      await invalidate(["rules"]);
      setRetiring(false);
      toast(`${rule.code} retired. Future packs leave it out; published packs keep it.`);
    },
  });
  const assetScope = f.appliesTo === "asset";
  const approveBlocked = assetScope && (!f.channels.length || !f.intents.length) ? "Choose at least one channel and one intent" : null;
  const error = save.error ?? approve.error;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-h2">
          <span className="font-mono">{rule.code}</span> {rule.title}
        </h2>
        <RuleStatusBadge status={rule.status} />
        <span className="text-sm text-muted">page {rule.page}</span>
      </div>
      {rule.textMismatchFlag && (
        <Notice tone="review" icon={<TriangleExclamationPoint className="size-5" aria-hidden />}>
          {NOTICES.ruleMismatch}
        </Notice>
      )}
      {error && <ErrorBanner error={error} onDismiss={() => {
            save.reset();
            approve.reset();
          }} />}

      <fieldset disabled={!draft} className="flex flex-col gap-3">
        <legend className="sr-only">Rule {rule.code}</legend>
        <Field label="Standard text (quoted in findings)" htmlFor="r-text" hint={draft ? "Correct it against the page on the left. It is frozen at approval." : undefined}>
          <Textarea id="r-text" rows={5} lang="vi" value={f.standardText} onChange={(e) => setF({ ...f, standardText: e.target.value })} className="text-plain" />
        </Field>
        {!draft && (
          <p className="-mt-2 flex items-center gap-1.5 text-xs text-muted">
            <Lock className="size-3.5" aria-hidden /> {rule.status === "approved" ? "Approved: the standard text is frozen." : "Retired: kept for history only."}
          </p>
        )}
        <details className="rounded-md border border-line bg-subtle px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">How to check · test case</summary>
          <p className="mt-2 text-plain">{rule.howToCheck || "—"}</p>
          <p className="mt-2 text-plain text-muted">{rule.testCase || "—"}</p>
        </details>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Check" htmlFor="r-check">
            <Select id="r-check" value={f.checkType} onChange={(e) => setF({ ...f, checkType: e.target.value as CheckType })}>
              {(["logo", "brand", "mas"] as const).map((c) => (
                <option key={c} value={c}>
                  {CHECK_NO[c]} {CHECK_LABEL[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Applies to" htmlFor="r-scope">
            <Select id="r-scope" value={f.appliesTo} onChange={(e) => setF({ ...f, appliesTo: e.target.value as RuleAppliesTo })}>
              <option value="asset">Asset (scored by AI)</option>
              <option value="process">Process (not scored)</option>
            </Select>
          </Field>
          <Field label="Severity" htmlFor="r-sev">
            <Select id="r-sev" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as RuleSeverity })}>
              {Object.entries(SEVERITY_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <fieldset className="rounded-md border border-line px-3 py-2">
          <legend className="px-1 text-sm font-medium text-ink-2">Channels</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => (
              <Checkbox key={c} label={c} checked={f.channels.includes(c)} onChange={(e) => setF({ ...f, channels: toggle(f.channels, c, e.target.checked) })} />
            ))}
          </div>
        </fieldset>
        <fieldset className="rounded-md border border-line px-3 py-2">
          <legend className="px-1 text-sm font-medium text-ink-2">Intents</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {(Object.keys(INTENT_LABEL) as Intent[]).map((i) => (
              <Checkbox key={i} label={INTENT_LABEL[i]} checked={f.intents.includes(i)} onChange={(e) => setF({ ...f, intents: toggle(f.intents, i, e.target.checked) })} />
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Checkbox label="Overridable" description="A Checker may override a finding citing it" checked={f.overridable} onChange={(e) => setF({ ...f, overridable: e.target.checked })} />
          <Checkbox label="Needs a manual check" description="A person must measure it before Approve" checked={f.needsManual} onChange={(e) => setF({ ...f, needsManual: e.target.checked })} />
        </div>
      </fieldset>

      <div className="flex flex-wrap items-start gap-2 border-t border-matte pt-3">
        {draft && (
          <>
            <Button icon={<Save className="size-4" aria-hidden />} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
              Save draft
            </Button>
            <span className="flex flex-col gap-1">
              <Button variant="primary" icon={<CircleCheck className="size-4" aria-hidden />} disabled={Boolean(approveBlocked)} loading={approve.isPending} onClick={() => approve.mutate()}>
                Approve rule
              </Button>
              {approveBlocked && <span className="text-xs text-muted">{approveBlocked}</span>}
            </span>
          </>
        )}
        {rule.status !== "retired" && (
          <Button variant="ghost" className="ml-auto text-fail-text" icon={<Archive className="size-4" aria-hidden />} onClick={() => setRetiring(true)}>
            Retire rule
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={retiring}
        title={`Retire ${rule.code}?`}
        body="Retired rules are left out of future rule packs. Published packs that include it keep it unchanged."
        confirmLabel="Retire rule"
        variant="destructive"
        isSubmitting={retire.isPending}
        error={retire.error}
        onConfirm={() => retire.mutate()}
        onCancel={() => setRetiring(false)}
      />
    </div>
  );
}

export function RulesPage() {
  const { guidelineId = "" } = useParams();
  const me = useMe();
  const wide = useWideScreen();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pageOverride, setPageOverride] = useState<number | null>(null);
  const q = useQuery({ queryKey: ["rules", "guideline", guidelineId], queryFn: () => api.listGuidelineRules(guidelineId) });
  const file = useQuery({
    queryKey: ["files", "guideline", guidelineId],
    queryFn: () => guidelineFileUrl(q.data!.guideline),
    enabled: Boolean(q.data),
    staleTime: Infinity,
  });
  if (!isOrgAdmin(me)) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  const { guideline, rules } = q.data;
  const rule = rules.find((r) => r.id === selectedId) ?? rules.find((r) => r.status === "draft") ?? rules[0];
  const page = pageOverride ?? rule?.page ?? 1;
  const counts = { draft: rules.filter((r) => r.status === "draft").length, approved: rules.filter((r) => r.status === "approved").length };

  return (
    <div>
      <PageHeader
        crumbs={[{ label: "Guidelines", to: "/admin/guidelines" }, { label: guideline.code }]}
        title={
          <>
            <span className="font-mono">{guideline.code}</span> {guideline.title}
          </>
        }
        meta={
          <>
            <GuidelineStatusBadge status={guideline.ingestionStatus} />
            <span className="text-sm text-muted">
              {guideline.versionLabel} · {guideline.pageCount} pages · {rules.length} rules ({counts.draft} to review, {counts.approved} approved)
            </span>
          </>
        }
      />
      {!wide && (
        <Notice tone="info" icon={<Monitor className="size-5" aria-hidden />} className="mb-3">
          {NOTICES.narrowRules}
        </Notice>
      )}
      {rules.length === 0 ? (
        <EmptyState title={guideline.ingestionStatus === "extracting" ? "Extracting rules…" : "No rules"} body={guideline.ingestionStatus === "failed" ? "Extraction failed. Upload the guideline again." : undefined} />
      ) : (
        <div className={cx("grid gap-4", wide ? "grid-cols-[15rem_minmax(0,1fr)_minmax(0,1fr)]" : "grid-cols-1")}>
          <nav aria-label="Rules" className={cx("rounded-lg border border-line bg-surface p-1", wide && "sticky top-20 max-h-[calc(100vh-7rem)] overflow-y-auto")}>
            <ul className="flex flex-col">
              {rules.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={r.id === rule?.id || undefined}
                    onClick={() => {
                      setSelectedId(r.id);
                      setPageOverride(null);
                    }}
                    className={cx("flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-subtle", r.id === rule?.id && "bg-info-bg")}
                  >
                    <span className="flex w-full items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold">{r.code}</span>
                      {r.textMismatchFlag && <TriangleExclamationPoint className="size-3.5 text-review-text" aria-label="Text mismatch" />}
                      <span className="ml-auto">
                        <RuleStatusBadge status={r.status} />
                      </span>
                    </span>
                    <span className="line-clamp-1 text-xs text-muted">{r.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div className="min-w-0">
            {file.data ? (
              <ArtworkViewer
                fileUrl={file.data}
                mime="application/pdf"
                pageCount={guideline.pageCount}
                currentPage={page}
                zoom={zoom}
                highlights={[]}
                selectedFindingId={null}
                onPageChange={setPageOverride}
                onZoomChange={setZoom}
                height="calc(100vh - 14rem)"
                showRegionList={false}
                label={`${guideline.code} page`}
              />
            ) : (
              <Card>
                <p className="text-muted">{file.isPending ? "Loading the PDF…" : "The source PDF is not stored in this prototype; compare against the original file."}</p>
              </Card>
            )}
          </div>
          <Card className="min-w-0">{rule && <RuleEditor key={`${rule.id}|${rule.status}`} rule={rule} />}</Card>
        </div>
      )}
    </div>
  );
}
