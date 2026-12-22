import { NeraCheck, useNeraCheck } from "../../components/NeraCheck";
// Owner: M3 (Ownership.md). SCR-13 Review screen (FR-REVIEW-02 … 08, FR-REVIEW-10, FR-ROLE-04): the artwork
// with evidence boxes, each check with its findings, manual checks, N/A confirmation, overrides,
// escalation, rejection and approval. The preparer sees it read-only (separation of duties).
import { StoredFileLink, claimSourcePath } from "../../components/StoredFileLink";
import type { Band, CheckType, DecisionKind, VersionDetailResponse } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, Flag, GitCompare, History, Keyboard, Monitor, ShieldX, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { ArtworkViewer, clampZoom } from "../../components/ArtworkViewer";
import { EscalatedChip, VersionStatusBadge } from "../../components/badges";
import { DecisionDialog } from "../../components/DecisionDialog";
import { useToast } from "../../components/feedback";
import { DecisionList, ShortcutHelpDialog, type ShortcutDefinition } from "../../components/records";
import { ApprovalReadinessBar, CheckResultPanel, FindingCard, ManualCheckChecklist } from "../../components/scoring";
import { Blocked, Button, Card, LinkButton, LoadingBlock, Meta, Notice, PageHeader, cx } from "../../components/ui";
import { api } from "../../data/client";
import { toApiError } from "../../data/errors";
import { useVersionFile } from "../../data/files";
import { idempotencyKey, useInvalidate } from "../../data/invalidate";
import { CHECK_ORDER, DECISION_LABEL, DISABLED, INTENT_LABEL, NOTICES, VERSION_STATUS_LABEL } from "../../lib/copy";
import { highlightsOf, latestFindings, ruleTitleOf } from "../../lib/evidence";
import { sgtDate } from "../../lib/format";
import { can } from "../../lib/permissions";
import { approvalBlockers, latestResults, manualFindings, naConfirmed, overrideTargets, type Blocker } from "../../lib/review-rules";
import { useWideScreen } from "../../lib/useMediaQuery";
import { reviewApi } from "./api";
import { OverrideDialog, type ReviewDecisionPayload } from "./OverrideDialog";

const SHORTCUTS_KEY = "bcai.review.shortcuts";

const SHORTCUTS: ShortcutDefinition[] = [
  { keys: ["J"], description: "Next finding" },
  { keys: ["K"], description: "Previous finding" },
  { keys: ["]"], description: "Next page" },
  { keys: ["["], description: "Previous page" },
  { keys: ["+"], description: "Zoom in" },
  { keys: ["-"], description: "Zoom out" },
  { keys: ["0"], description: "Reset zoom" },
  { keys: ["?"], description: "Show this help" },
];

type DialogState = { mode: DecisionKind; checkType?: CheckType; fromBand?: Band | null } | null;

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

function ReviewWorkspace({ d, onReload }: { d: VersionDetailResponse; onReload: () => void }) {
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const invalidate = useInvalidate();
  const wide = useWideScreen();
  const { campaign, asset, version: v } = d;
  const file = useVersionFile(v.id);
  const visual = useNeraCheck(d.packs,v,file.data?.url,d.claims.length);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [measured, setMeasured] = useState<Set<string>>(() => new Set());
  const [dialog, setDialog] = useState<DialogState>(null);
  const [locked, setLocked] = useState<Set<CheckType>>(() => new Set());
  const [help, setHelp] = useState(false);
  const helpButton = useRef<HTMLButtonElement>(null);
  const helpOrigin = useRef<HTMLElement | null>(null);
  const decisionSection = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useSearchParams();
  const decisionId = search.get("decision");
  const selectedDecision = decisionId ? d.decisions.find(({ id }) => id === decisionId) : undefined;
  const [shortcutsOn, setShortcutsOn] = useState(() => localStorage.getItem(SHORTCUTS_KEY) !== "off");
  const key = useRef(idempotencyKey());
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const history = useQuery({ queryKey: ["history", "version", v.id], queryFn: () => api.listVersionHistory(v.id) });
  const names = useMemo(() => new Map((history.data ?? []).map((e) => [e.actorId, e.actorName])), [history.data]);

  const items = useMemo(() => latestFindings(d), [d]);
  const highlights = useMemo(() => highlightsOf(items), [items]);
  const results = latestResults(d);
  const manual = manualFindings(d).map((m) => ({ findingId: m.finding.id, ruleCode: m.finding.ruleCode ?? "—", checkType: m.checkType, text: m.finding.evidence }));
  const isPreparer = v.preparedBy === me.user.id;
  const isChecker = can(me, "review.decide", campaign.id);
  const open = v.status === "in_review" && d.isLatest;
  const canAct = open && isChecker && !isPreparer;
  const blockers = approvalBlockers(d, ticked);
  const measurements = d.measurements ?? [];
  const unmeasured = measurements.filter((m) => !measured.has(m.code));
  const actReason = isPreparer ? DISABLED.preparedThis : !isChecker ? "Only a Checker of this campaign can decide" : !d.isLatest ? DISABLED.newerVersion : !open ? `Decisions are closed (${VERSION_STATUS_LABEL[v.status]})` : null;
  const approveReason = actReason ?? (visual.blocked ? "Check the Nera preflight before approval" : null) ?? (v.escalated ? DISABLED.escalated : blockers.length ? "Resolve the blockers first" : unmeasured.length ? `Confirm ${unmeasured.length} measured rule${unmeasured.length === 1 ? "" : "s"}` : null);

  const decide = useMutation({
    mutationFn: (p: ReviewDecisionPayload & { kind: DecisionKind; checkType?: CheckType }) =>
      reviewApi.submitDecision(v.id, {
        kind: p.kind,
        expectedStatus: v.status,
        idempotencyKey: key.current,
        checkType: p.checkType,
        toBand: p.toBand,
        comment: p.comment,
        evidenceFileName: p.evidenceFileName,
        evidenceFile: p.evidenceFile,
        tickedManualFindingIds: p.kind === "approve" ? [...ticked] : undefined,
        confirmedRuleCodes: p.kind === "approve" ? [...measured] : undefined,
      }),
    onSuccess: async (dec) => {
      await invalidate();
      setDialog(null);
      toast(`Decision recorded: ${DECISION_LABEL[dec.kind]} (${dec.displayId}) on ${v.displayRef}.`);
      if (dec.kind === "approve" || dec.kind === "reject") void navigate("/review-queue");
    },
    onError: (e) => {
      if (toApiError(e).code === "NOT_OVERRIDABLE" && dialog?.checkType) setLocked((s) => new Set(s).add(dialog.checkType!));
    },
  });

  const openDialog = (s: NonNullable<DialogState>) => {
    dialogTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    key.current = idempotencyKey();
    decide.reset();
    setDialog(s);
  };

  const closeDialog = () => {
    const trigger = dialogTrigger.current;
    setDialog(null);
    requestAnimationFrame(() => trigger?.focus());
  };

  const openHelp = useCallback(() => {
    helpOrigin.current = document.activeElement instanceof HTMLElement && document.activeElement.tabIndex >= 0
      ? document.activeElement
      : helpButton.current;
    setHelp(true);
  }, []);
  const closeHelp = () => {
    const origin = helpOrigin.current;
    setHelp(false);
    requestAnimationFrame(() => (origin?.isConnected ? origin : helpButton.current)?.focus());
  };

  useEffect(() => {
    if (!decisionId) return;
    const section = decisionSection.current;
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  }, [decisionId]);

  const selectFromList = useCallback(
    (id: string) => {
      const f = items.find((i) => i.finding.id === id)?.finding;
      if (f && f.page !== page) setPage(f.page);
      setSelected(id);
    },
    [items, page],
  );
  const selectFromRegion = (id: string) => {
    selectFromList(id);
    requestAnimationFrame(() => document.getElementById(`finding-${id}`)?.focus());
  };

  const jump = (b: Blocker) => {
    const target = b.kind === "manual"
      ? document.getElementById(`manual-${b.findingId}`)
      : b.kind === "escalated"
        ? document.getElementById("review-escalation")
        : document.getElementById(`check-${b.checkType}-title`);
    const confirm = b.kind === "na" ? document.getElementById(`confirm-na-${b.checkType}`) : null;
    const destination = confirm instanceof HTMLButtonElement && !confirm.disabled ? confirm : target;
    if (!destination) return;

    if (destination.tabIndex < 0) destination.tabIndex = -1;
    destination.focus({ preventScroll: true });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    destination.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };

  // Single-key shortcuts outside text fields; they never decide anything (FR-REVIEW-10, WCAG 2.1.4).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutsOn || help || dialog || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "?") openHelp();
      else if ((key === "j" || key === "k") && items.length) {
        const index = items.findIndex((i) => i.finding.id === selected);
        const offset = key === "j" ? 1 : -1;
        const next = index < 0 ? (offset === 1 ? 0 : items.length - 1) : (index + offset + items.length) % items.length;
        const findingId = items[next]!.finding.id;
        selectFromList(findingId);
        requestAnimationFrame(() => document.getElementById(`finding-${findingId}`)?.focus({ preventScroll: true }));
      } else if (e.key === "]") setPage((p) => Math.min(v.pageCount, p + 1));
      else if (e.key === "[") setPage((p) => Math.max(1, p - 1));
      else if (e.key === "+" || e.key === "=") setZoom((z) => clampZoom(z + 0.25));
      else if (e.key === "-") setZoom((z) => clampZoom(z - 0.25));
      else if (e.key === "0") setZoom(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcutsOn, items, selected, selectFromList, v.pageCount, dialog, help, openHelp]);

  const base = `/campaigns/${campaign.id}/assets/${asset.id}/versions/${v.id}`;
  const approveButton = (
    <Blocked reason={canAct || isPreparer ? approveReason : null}>
      <Button variant="primary" icon={<CircleCheck className="size-4" aria-hidden />} disabled={Boolean(approveReason)} onClick={() => openDialog({ mode: "approve" })}>
        Approve
      </Button>
    </Blocked>
  );

  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Review queue", to: "/review-queue" },
          { label: campaign.name, to: `/campaigns/${campaign.id}` },
          { label: asset.displayId, to: `/campaigns/${campaign.id}/assets/${asset.id}` },
          { label: `v${v.versionNo} review` },
        ]}
        title={
          <>
            Review <span className="font-mono">{v.displayRef}</span> {asset.name}
          </>
        }
        meta={
          <>
            <VersionStatusBadge status={v.status} isSuperseded={d.isSuperseded} size="md" />
            {v.escalated && (
              <span id="review-escalation" tabIndex={-1}>
                <EscalatedChip size="md" />
              </span>
            )}
            <span className="text-sm text-muted">Prepared by {d.preparerName}</span>
            <span className="text-sm text-muted">Review deadline {sgtDate(campaign.reviewDeadline)}</span>
          </>
        }
        actions={
          <>
            {v.versionNo > 1 && (
              <LinkButton size="sm" to={`${base}/compare`} icon={<GitCompare className="size-4" aria-hidden />}>
                Compare with v{v.versionNo - 1}
              </LinkButton>
            )}
            <LinkButton size="sm" to={`${base}/history`} icon={<History className="size-4" aria-hidden />}>
              History
            </LinkButton>
            <Button size="sm" variant="ghost" icon={<Keyboard className="size-4" aria-hidden />} ref={helpButton} onClick={openHelp} aria-label="Keyboard shortcuts">
              ?
            </Button>
          </>
        }
      />

      {!wide && (
        <Notice tone="info" icon={<Monitor className="size-5" aria-hidden />} className="mb-3">
          {NOTICES.narrowReview}
        </Notice>
      )}
      {isPreparer && (
        <Notice tone="esc" icon={<ShieldX className="size-5" aria-hidden />} className="mb-3" title={DISABLED.preparedThis}>
          Separation of duties: you can read this version, but every decision is disabled.
        </Notice>
      )}
      {!open && !isPreparer && (
        <Notice tone="na" className="mb-3" title={`This version is ${VERSION_STATUS_LABEL[v.status].toLowerCase()}`}>
          {d.isLatest ? "Decisions are only taken while a version is in review." : DISABLED.newerVersion}
        </Notice>
      )}

      <div className="sticky top-14 z-20 mb-4 bg-canvas/95 py-2 backdrop-blur">
        <ApprovalReadinessBar
          blockers={blockers}
          reason={approveReason}
          canApprove={!approveReason}
          onJumpToBlocker={jump}
          actions={
            <>
              <Button
                variant="destructive"
                icon={<Undo2 className="size-4" aria-hidden />}
                disabled={!canAct}
                title={actReason ?? undefined}
                onClick={() => openDialog({ mode: "reject" })}
              >
                Reject
              </Button>
              {approveButton}
            </>
          }
        />
      </div>

      <NeraCheck check={visual} bands={d.effectiveBands} review />
      <div className={cx("grid gap-5", wide ? "grid-cols-[minmax(0,55fr)_minmax(0,45fr)]" : "grid-cols-1")}>
        <div className="flex min-w-0 flex-col gap-4">
          <div className={cx(wide && "sticky top-32")}>
            <ArtworkViewer
              fileUrl={file.data?.url ?? null}
              mime={v.mime}
              pageCount={v.pageCount}
              currentPage={page}
              zoom={zoom}
              highlights={highlights}
              selectedFindingId={selected}
              onPageChange={setPage}
              onZoomChange={setZoom}
              onSelectFinding={selectFromRegion}
              height={wide ? "calc(100vh - 15rem)" : "min(70vh, 720px)"}
              label={`${v.displayRef} artwork`}
            />
          </div>
          <Card title="Submission record & claims">
            <Meta
              items={[
                { label: "Channel", value: v.channel ?? "—" },
                { label: "Intent", value: v.intent ? INTENT_LABEL[v.intent] : "—" },
                { label: "Caption", value: v.caption ? <span className="text-plain">{v.caption}</span> : "—" },
                { label: "Landing link", value: v.landingUrl ? <span className="break-all">{v.landingUrl}</span> : "—" },
              ]}
            />
            <ul className="mt-3 flex flex-col gap-1.5 text-sm">
              {d.claims.length === 0 && <li className="text-muted">No claims were registered.</li>}
              {d.claims.map((c) => (
                <li key={c.id}>
                  <span className="font-mono text-xs font-semibold">{c.displayId}</span> <span className="text-plain">“{c.text}”</span>{" "}
                  <span className="text-xs text-muted">
                    · {c.sourceRef}
                    {c.limits ? ` · ${c.limits}` : ""}
                    {c.sourceFileName && (
                      <>
                        {" · "}
                        <StoredFileLink href={claimSourcePath(d.version.id, c.id)} name={c.sourceFileName} />
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {CHECK_ORDER.map((ct) => {
            const band = d.effectiveBands[ct];
            const run = d.runs.filter((r) => r.checkType === ct).sort((a, b) => b.round - a.round)[0];
            const findings = items.filter((i) => i.checkType === ct);
            const override = d.decisions.filter((x) => x.kind === "override" && x.checkType === ct).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
            const confirmed = naConfirmed(d, ct);
            const canOverride = overrideTargets(band).length > 0;
            const overrideReason = actReason ?? (locked.has(ct) ? DISABLED.notOverridable : null);
            return (
              <CheckResultPanel
                key={ct}
                checkType={ct}
                run={run}
                result={results[ct]}
                effectiveBand={band}
                override={override}
                naConfirmed={confirmed}
                actions={
                  <>
                    {canOverride && (
                      <Blocked reason={canAct || isPreparer || locked.has(ct) ? overrideReason : null}>
                        <Button size="sm" disabled={Boolean(overrideReason)} onClick={() => openDialog({ mode: "override", checkType: ct, fromBand: band })}>
                          Override check {ct === "logo" ? "01" : ct === "brand" ? "02" : "03"}
                        </Button>
                      </Blocked>
                    )}
                    {band === "na" && !confirmed && (
                      <Blocked reason={canAct || isPreparer ? actReason : null}>
                        <Button id={`confirm-na-${ct}`} size="sm" disabled={Boolean(actReason)} onClick={() => openDialog({ mode: "confirm_na", checkType: ct })}>
                          Confirm N/A
                        </Button>
                      </Blocked>
                    )}
                  </>
                }
              >
                {findings.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {findings.map(({ finding: f, checkType }) => (
                      <FindingCard key={f.id} id={`finding-${f.id}`} finding={f} ruleCode={f.ruleCode ?? "—"} ruleTitle={ruleTitleOf(f, checkType)} isSelected={selected === f.id} onSelect={selectFromList} />
                    ))}
                  </div>
                )}
              </CheckResultPanel>
            );
          })}

          <ManualCheckChecklist
            items={manual}
            checkedIds={[...ticked]}
            disabled={!canAct}
            disabledReason={actReason ?? undefined}
            onToggle={(id, checked) =>
              setTicked((s) => {
                const n = new Set(s);
                if (checked) n.add(id);
                else n.delete(id);
                return n;
              })
            }
          />

          {measurements.length > 0 && (
            <Card title="Measure before approving">
              <p className="mb-2 text-xs text-muted">Measure each rule on the original at its display size. Approval is refused until every rule is confirmed.</p>
              <ul className="flex flex-col gap-2 text-sm">
                {measurements.map((m) => (
                  <li key={m.code}>
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        disabled={!canAct}
                        checked={measured.has(m.code)}
                        onChange={(e) =>
                          setMeasured((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(m.code);
                            else n.delete(m.code);
                            return n;
                          })
                        }
                      />
                      <span>
                        <span className="font-mono text-xs font-semibold">{m.code}</span> <span className="text-plain">{m.text}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Other actions">
            <div className="flex flex-wrap items-start gap-3">
              <Blocked reason={canAct || isPreparer ? (actReason ?? (v.escalated ? "Already escalated — waiting for an Admin" : null)) : null}>
                <Button icon={<Flag className="size-4" aria-hidden />} disabled={!canAct || v.escalated} onClick={() => openDialog({ mode: "escalate" })}>
                  Escalate to Admin
                </Button>
              </Blocked>
              <p className="max-w-sm text-xs text-muted">Escalate when you need a campaign Admin's guidance. Reject stays possible while escalated; Approve does not.</p>
            </div>
          </Card>

          <div ref={decisionSection} tabIndex={-1} className="scroll-mt-40">
            <Card title="Decisions">
              {decisionId && (
                <>
                  {!selectedDecision && <p className="mb-2 text-sm text-muted">This decision could not be found.</p>}
                  <Button size="sm" onClick={() => {
                    const next = new URLSearchParams(search);
                    next.delete("decision");
                    setSearch(next, { replace: true });
                  }}>
                    Show all decisions
                  </Button>
                </>
              )}
              <DecisionList decisions={selectedDecision ? [selectedDecision] : d.decisions} nameOf={(id) => names.get(id)} />
            </Card>
          </div>
        </div>
      </div>

      {dialog?.mode === "override" && dialog.checkType ? (
        <OverrideDialog
          key={dialog.checkType}
          checkType={dialog.checkType}
          fromBand={dialog.fromBand ?? null}
          submitting={decide.isPending}
          error={decide.error}
          onSubmit={(payload) => decide.mutate({ ...payload, kind: "override", checkType: dialog.checkType })}
          onClose={closeDialog}
          onReload={() => {
            closeDialog();
            onReload();
          }}
        />
      ) : dialog && (
        <DecisionDialog
          key={`${dialog.mode}-${dialog.checkType ?? ""}`}
          open
          mode={dialog.mode}
          displayRef={v.displayRef}
          targetCheck={dialog.checkType}
          fromBand={dialog.fromBand}
          manualCount={ticked.size}
          isSubmitting={decide.isPending}
          error={decide.error}
          onSubmit={(p) => decide.mutate({ ...p, kind: dialog.mode, checkType: dialog.checkType })}
          onClose={closeDialog}
          onReload={() => {
            closeDialog();
            onReload();
          }}
        />
      )}
      <ShortcutHelpDialog
        open={help}
        shortcuts={SHORTCUTS}
        shortcutsEnabled={shortcutsOn}
        onToggleShortcuts={(on) => {
          setShortcutsOn(on);
          localStorage.setItem(SHORTCUTS_KEY, on ? "on" : "off");
        }}
        onClose={closeHelp}
      />
    </div>
  );
}

export function ReviewPage() {
  const { versionId = "" } = useParams();
  const q = useQuery({ queryKey: ["review", "version", versionId], queryFn: () => api.getVersionDetail(versionId) });
  if (q.isPending) return <LoadingBlock rows={8} />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  // A new status (after a decision or a reload) starts a fresh workspace: ticks never carry over.
  return <ReviewWorkspace key={`${q.data.version.id}|${q.data.version.statusChangedAt}`} d={q.data} onReload={() => void q.refetch()} />;
}
