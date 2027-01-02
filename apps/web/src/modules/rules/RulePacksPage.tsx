// Owner: M6 (Ownership.md). SCR-22 Rule packs (FR-RULE-05, 06): versioned packs of approved rules per channel
// set. A published pack never changes; a flawed one is revoked with a reason and a new version published.
import type { Channel, CheckType, Rule, RulePack } from "@bcai/contracts";
import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { Ban, Package, Plus, RotateCw, Send } from "lucide-react";
import { useState } from "react";
import { Navigate } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { PackStatusBadge } from "../../components/badges";
import { ConfirmDialog, ErrorBanner, Modal, useToast } from "../../components/feedback";
import { Button, Checkbox, EmptyState, Field, Input, LoadingBlock, Mono, Notice, PageHeader, Textarea } from "../../components/ui";
import { api } from "../../data/client";
import { useInvalidate } from "../../data/invalidate";
import { CHANNEL_LABEL, CHECK_LABEL, CHECK_NO, CHECK_ORDER, CONFIRM } from "../../lib/copy";
import { endOfSgtDay, sgtDate, startOfSgtDay, toDateInput } from "../../lib/format";
import { isOrgAdmin } from "../../lib/permissions";
import { packRules } from "./pack-rules";

interface PackForm {
  code: string;
  version: string;
  channels: Channel[];
  validFrom: string;
  validUntil: string;
  ruleIds: string[];
  qaCaseRefs: string;
}

const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

function nextVersion(packs: RulePack[], code: string): string {
  const versions = packs.filter((p) => p.code === code && p.status !== "draft").map((p) => p.version.split(".").map(Number));
  if (!versions.length) return "1.0.0";
  versions.sort((a, b) => b[0]! - a[0]! || b[1]! - a[1]! || b[2]! - a[2]!);
  const [ma, mi, pa] = versions[0]!;
  return `${ma}.${mi}.${pa! + 1}`;
}

function PackEditor({ initial, rules, onClose }: { initial: PackForm; rules: Rule[]; onClose: () => void }) {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [f, setF] = useState<PackForm>(initial);
  const [confirming, setConfirming] = useState(false);
  const publish = useMutation({
    mutationFn: () =>
      api.publishRulePack({
        code: f.code.trim(),
        version: f.version.trim(),
        market: "SG",
        channels: f.channels,
        validFrom: startOfSgtDay(f.validFrom),
        validUntil: f.validUntil ? endOfSgtDay(f.validUntil) : null,
        ruleIds: f.ruleIds,
        qaCaseRefs: f.qaCaseRefs
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      }),
    onSuccess: async (p) => {
      await invalidate(["rules", "campaigns"]);
      toast(`${p.code}@${p.version} published with ${p.ruleIds.length} rules.`);
      onClose();
    },
    onError: () => setConfirming(false),
  });
  const ref = `${f.code || "…"}@${f.version || "…"}`;
  const missing = !f.code.trim() || !/^\d+\.\d+\.\d+$/.test(f.version.trim()) || !f.channels.length || !f.ruleIds.length || !f.validFrom;

  return (
    <>
      <Modal
        open={!confirming}
        onOpenChange={(o) => !o && onClose()}
        title="Publish rule pack"
        description="Choose approved rules only. A draft rule cannot join a pack."
        width={760}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" icon={<Send className="size-4" aria-hidden />} disabled={missing} onClick={() => setConfirming(true)}>
              Publish {ref}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {publish.error && <ErrorBanner error={publish.error} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pack code" htmlFor="p-code" required>
              <Input id="p-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="NF-PACK-SG-DIGITAL" />
            </Field>
            <Field label="Version" htmlFor="p-version" required hint="Semantic version, for example 1.0.2.">
              <Input id="p-version" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} />
            </Field>
            <Field label="Valid from" htmlFor="p-from" required>
              <Input id="p-from" type="date" value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} />
            </Field>
            <Field label="Valid until (optional)" htmlFor="p-until">
              <Input id="p-until" type="date" value={f.validUntil} onChange={(e) => setF({ ...f, validUntil: e.target.value })} />
            </Field>
          </div>
          <fieldset className="rounded-md border border-line px-3 py-2">
            <legend className="px-1 text-sm font-medium text-ink-2">Channels (market SG)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => (
                <Checkbox
                  key={c}
                  label={c}
                  checked={f.channels.includes(c)}
                  onChange={(e) => setF({ ...f, channels: e.target.checked ? [...f.channels, c] : f.channels.filter((x) => x !== c) })}
                />
              ))}
            </div>
          </fieldset>
          {CHECK_ORDER.map((ct: CheckType) => {
            const group = rules.filter((r) => r.checkType === ct && r.status !== "retired");
            return (
              <fieldset key={ct} className="rounded-md border border-line px-3 py-2">
                <legend className="px-1 text-sm font-medium text-ink-2">
                  Check {CHECK_NO[ct]} {CHECK_LABEL[ct]} ({group.filter((r) => f.ruleIds.includes(r.id)).length}/{group.length})
                </legend>
                <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                  {group.map((r) => (
                    <Checkbox
                      key={r.id}
                      disabled={r.status !== "approved"}
                      label={
                        <>
                          <span className="font-mono text-xs font-semibold">{r.code}</span> <span className="text-sm">{r.title}</span>
                        </>
                      }
                      description={r.status !== "approved" ? "Draft — approve it first" : `${r.severity}${r.overridable ? "" : " · not overridable"}${r.needsManual ? " · manual" : ""}`}
                      checked={f.ruleIds.includes(r.id)}
                      onChange={(e) => setF({ ...f, ruleIds: e.target.checked ? [...f.ruleIds, r.id] : f.ruleIds.filter((x) => x !== r.id) })}
                    />
                  ))}
                </div>
              </fieldset>
            );
          })}
          <Field label="QA case references" htmlFor="p-qa" hint="Comma-separated, for example QA-LG-09, QA-AD-05.">
            <Textarea id="p-qa" rows={2} value={f.qaCaseRefs} onChange={(e) => setF({ ...f, qaCaseRefs: e.target.value })} />
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirming}
        title={`Publish ${ref}`}
        body={CONFIRM.publishPack(ref)}
        confirmLabel="Publish"
        isSubmitting={publish.isPending}
        error={publish.error}
        onConfirm={() => publish.mutate()}
        onCancel={() => setConfirming(false)}
      >
        <p className="text-sm text-muted">
          {f.ruleIds.length} rules · {f.channels.join(", ")} · from {f.validFrom}
        </p>
      </ConfirmDialog>
    </>
  );
}

function RevokeDialog({ pack, onClose }: { pack: RulePack; onClose: () => void }) {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [reason, setReason] = useState("");
  const ref = `${pack.code}@${pack.version}`;
  const revoke = useMutation({
    mutationFn: () => api.revokeRulePack(pack.id, reason.trim()),
    onSuccess: async () => {
      await invalidate(["rules", "campaigns", "release"]);
      toast(`${ref} revoked.`);
      onClose();
    },
  });
  // A reason is required and nothing more (Access_and_Rules.md FR-RULE-06; SRS P-07 sets no length for it),
  // matching the API. The 10-character rule the screen had is gone (bug report item 27, KEM 2026-12-21).
  const [tried, setTried] = useState(false);
  const missing = reason.trim().length === 0;
  return (
    <ConfirmDialog
      open
      title={`Revoke ${ref}`}
      body={CONFIRM.revokePack(ref)}
      confirmLabel="Revoke pack"
      variant="destructive"
      isSubmitting={revoke.isPending}
      error={revoke.error}
      onConfirm={() => {
        setTried(true);
        if (!missing) revoke.mutate();
      }}
      onCancel={onClose}
    >
      <Field label="Reason" htmlFor="revoke-reason" required hint="Shown on the pack and recorded in history." error={tried && missing ? "Write the reason for revoking this pack." : null}>
        <Textarea id="revoke-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ConfirmDialog>
  );
}

export function RulePacksPage() {
  const me = useMe();
  const [editor, setEditor] = useState<PackForm | null>(null);
  const [revoking, setRevoking] = useState<RulePack | null>(null);
  const packs = useQuery({ queryKey: ["rules", "packs"], queryFn: () => api.listRulePacks() });
  const guidelines = useQuery({ queryKey: ["rules", "guidelines"], queryFn: () => api.listGuidelines(), enabled: isOrgAdmin(me) });
  const ruleSets = useQueries({
    queries: (guidelines.data ?? []).map((g) => ({ queryKey: ["rules", "guideline", g.id], queryFn: () => api.listGuidelineRules(g.id) })),
  });
  if (!isOrgAdmin(me)) return <Navigate to="/403" replace />;
  if (packs.isPending) return <LoadingBlock rows={5} />;
  if (packs.error) return <QueryError error={packs.error} onRetry={() => void packs.refetch()} />;
  const { rules, settled, unreadable, canStartFrom } = packRules(
    (guidelines.data ?? []).map((guideline, i) => ({ guideline, rules: ruleSets[i]?.data?.rules ?? null, failed: ruleSets[i]?.isError ?? false })),
  );
  const rulesReady = guidelines.isSuccess && settled;
  const retryRules = () => {
    if (guidelines.isError) void guidelines.refetch();
    for (const q of ruleSets) if (q.isError) void q.refetch();
  };
  const codeOf = (id: string) => rules.find((r) => r.id === id)?.code ?? id;

  const startNew = (from?: RulePack) => {
    const code = from?.code ?? "NF-PACK-SG-DIGITAL";
    setEditor({
      code,
      version: from?.status === "draft" ? from.version : nextVersion(packs.data, code),
      channels: from?.channels ?? ["social", "web", "email"],
      validFrom: from?.status === "draft" ? toDateInput(from.validFrom) || today() : today(),
      validUntil: from?.validUntil ? toDateInput(from.validUntil) : "",
      ruleIds: (from?.ruleIds ?? []).filter((id) => rules.find((r) => r.id === id)?.status === "approved"),
      qaCaseRefs: from?.manifest.qaCaseRefs.join(", ") ?? "",
    });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Rules library"
        title="Rule packs"
        subtitle="Campaigns map a published pack to each channel. Scoring records the pack it used; release Gate 5 refuses a revoked one."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} disabled={!rulesReady} onClick={() => startNew()}>
            New pack version
          </Button>
        }
      />
      {(guidelines.isError || unreadable.length > 0) && (
        <Notice tone="review" role="alert" className="mb-4" title={guidelines.isError ? "The guidelines could not be read" : `Could not read the rules of ${unreadable.join(", ")}`}>
          <p>
            {guidelines.isError
              ? "A new pack version needs their rules."
              : "You can publish a pack from the rules of the other guidelines. A pack that holds rules of this guideline cannot be copied until it is readable again."}
          </p>
          <Button size="sm" className="mt-2" icon={<RotateCw className="size-4" aria-hidden />} onClick={retryRules}>
            Retry
          </Button>
        </Notice>
      )}
      {packs.data.length === 0 ? (
        <EmptyState icon={<Package className="size-8" aria-hidden />} title="No rule packs" body="Publish the first pack from approved rules." />
      ) : (
        <ul className="flex flex-col gap-3">
          {packs.data.map((p) => (
            <li key={p.id} className="rounded-lg border border-line bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="flex flex-wrap items-center gap-2 text-h3">
                    <Mono className="text-sm font-semibold">
                      {p.code}@{p.version}
                    </Mono>
                    <PackStatusBadge status={p.status} />
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    {p.market} · {p.channels.join(", ")} · valid {sgtDate(p.validFrom)}
                    {p.validUntil ? ` → ${sgtDate(p.validUntil)}` : " onward"} · {p.ruleIds.length} rules
                    {p.publishedAt ? ` · published ${sgtDate(p.publishedAt)}` : ""}
                  </p>
                  {p.revokedReason && <p className="mt-1 text-sm text-fail-text text-plain">Revoked: {p.revokedReason}</p>}
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-ink-2">Rules and manifest</summary>
                    <ul className="mt-1 flex flex-wrap gap-1.5">
                      {p.ruleIds.map((id) => (
                        <li key={id} className="rounded-sm bg-subtle px-1.5 py-0.5 font-mono text-xs">
                          {codeOf(id)}
                        </li>
                      ))}
                    </ul>
                    {p.manifest.rules.length > 0 && <p className="mt-1 text-xs text-muted">{p.manifest.rules.length} rule text hashes · QA cases: {p.manifest.qaCaseRefs.join(", ") || "—"}</p>}
                  </details>
                </div>
                <div className="flex flex-wrap gap-2">
                  {p.status === "draft" && (
                    <Button size="sm" variant="primary" disabled={!rulesReady || !canStartFrom(p)} onClick={() => startNew(p)}>
                      Continue draft
                    </Button>
                  )}
                  {p.status === "published" && (
                    <>
                      <Button size="sm" disabled={!rulesReady || !canStartFrom(p)} onClick={() => startNew(p)}>
                        New version from this
                      </Button>
                      <Button size="sm" variant="ghost" className="text-fail-text" icon={<Ban className="size-4" aria-hidden />} onClick={() => setRevoking(p)}>
                        Revoke
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editor && <PackEditor initial={editor} rules={rules} onClose={() => setEditor(null)} />}
      {revoking && <RevokeDialog pack={revoking} onClose={() => setRevoking(null)} />}
    </div>
  );
}
