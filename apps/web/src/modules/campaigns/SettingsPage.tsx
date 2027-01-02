// Owner: M5 (Ownership.md). SCR-06 Campaign settings (FR-CAMP-02 … 04, FR-AUTH-02, FR-ROLE-01, 02):
// details and status, members and invitations, rule pack per channel, allowed marks.
import type { AllowedMark, Campaign, CampaignStatus, Channel, Role } from "@bcai/contracts";
import { canChangeCampaignStatus } from "../../../../../packages/domain/src/campaigns/index";
import { useFlag } from "../../app/flags-context";
import { UPLOAD_LIMITS } from "@bcai/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Archive, CirclePause, CirclePlay, ImagePlus, Save, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Navigate, useParams } from "react-router";
import { QueryError } from "../../app/errors";
import { useMe } from "../../app/session";
import { PackStatusBadge } from "../../components/badges";
import { CampaignHeader } from "../../components/CampaignHeader";
import { ConfirmDialog, ErrorBanner, Modal, useToast } from "../../components/feedback";
import { CopyableLinkField } from "../../components/records";
import { Button, Card, Checkbox, EmptyState, Field, Input, LoadingBlock, Notice, Select, Tabs } from "../../components/ui";
import { api, MOCK_MODE } from "../../data/client";
import { ApiRequestError } from "../../data/errors";
import { useInvalidate } from "../../data/invalidate";
import { CHANNEL_LABEL, CONFIRM, DISABLED, ROLE_LABEL } from "../../lib/copy";
import { endOfSgtDay, sgtDate, sgtDateTime, startOfSgtDay, toDateInput } from "../../lib/format";
import { can } from "../roles/permissions";
import { sha256File } from "../../lib/sha256";
import { sniffMime } from "../../lib/pdf";

type Tab = "details" | "members" | "packs" | "marks";
const ROLES: Role[] = ["maker", "checker", "admin"];
const CHANNELS = Object.keys(CHANNEL_LABEL) as Channel[];

// ------------------------------------------------------------------ Details & status

function DetailsTab({ campaign, readOnly }: { campaign: Campaign; readOnly: boolean }) {
  const invalidate = useInvalidate();
  const toast = useToast();
  const rolesOn = useFlag("roles.enabled");
  const members = useQuery({ queryKey: ["campaigns", "members", campaign.id], queryFn: () => api.listCampaignMembers(campaign.id), enabled: rolesOn });
  const [name, setName] = useState(campaign.name);
  const [ownerId, setOwnerId] = useState(campaign.ownerId);
  const [deadline, setDeadline] = useState(toDateInput(campaign.reviewDeadline));
  const [endsAt, setEndsAt] = useState(toDateInput(campaign.endsAt));
  const [confirm, setConfirm] = useState<CampaignStatus | null>(null);
  useEffect(() => {
    setName(campaign.name);
    setOwnerId(campaign.ownerId);
    setDeadline(toDateInput(campaign.reviewDeadline));
    setEndsAt(toDateInput(campaign.endsAt));
  }, [campaign]);

  const save = useMutation({
    mutationFn: () => api.updateCampaign(campaign.id, { name, ownerId, reviewDeadline: deadline ? endOfSgtDay(deadline) : null, endsAt: endOfSgtDay(endsAt) }),
    onSuccess: async () => {
      await invalidate(["campaigns", "history"]);
      toast("Campaign settings saved");
    },
  });
  const status = useMutation({
    mutationFn: (s: CampaignStatus) => api.updateCampaign(campaign.id, { status: s }),
    onSuccess: async (c) => {
      await invalidate();
      setConfirm(null);
      toast(`Campaign is now ${c.status}`);
    },
  });

  const admins = (members.data ?? []).filter((m) => m.roles.includes("admin"));
  // A new end date in the past would block every upload and release at once; an unchanged one can stay.
  const endInPast = endsAt !== toDateInput(campaign.endsAt) && endsAt < toDateInput(new Date().toISOString());
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Details">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!endInPast) save.mutate();
          }}
        >
          {save.error && <ErrorBanner error={save.error} />}
          <fieldset disabled={readOnly} className="flex flex-col gap-4">
            <Field label="Name" htmlFor="s-name" required>
              <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Owner" htmlFor="s-owner" hint="Ownership moves only to another Admin of this campaign.">
              <Select id="s-owner" value={ownerId} disabled={!rolesOn || !members.isSuccess} onChange={(e) => setOwnerId(e.target.value)}>
                {admins.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
                {!admins.some((m) => m.userId === ownerId) && <option value={ownerId}>{campaign.ownerName}</option>}
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Review deadline (SGT)" htmlFor="s-deadline">
                <Input id="s-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </Field>
              <Field label="End date (SGT)" htmlFor="s-end" hint="Release is blocked after this day (gate 4)." error={endInPast ? "The end date cannot be in the past." : undefined} required>
                <Input id="s-end" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} aria-invalid={endInPast} />
              </Field>
            </div>
            <div>
              <Button type="submit" variant="primary" icon={<Save className="size-4" aria-hidden />} loading={save.isPending} disabled={endInPast}>
                Save settings
              </Button>
            </div>
          </fieldset>
          {readOnly && <p className="text-xs text-muted">{DISABLED.campaignArchived}</p>}
        </form>
      </Card>

      <Card title="Status">
        <p className="text-sm text-ink-2">
          <strong>Active</strong>: normal work. <strong>Locked</strong>: a pause — no new versions, submissions or releases; reviews continue. <strong>Archived</strong>: read-only and
          hidden from lists; it cannot be reopened.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {canChangeCampaignStatus(campaign.status, "active") && (
            <Button icon={<CirclePlay className="size-4" aria-hidden />} onClick={() => setConfirm("active")}>
              Unlock
            </Button>
          )}
          {canChangeCampaignStatus(campaign.status, "locked") && (
            <Button icon={<CirclePause className="size-4" aria-hidden />} onClick={() => setConfirm("locked")}>
              Lock
            </Button>
          )}
          {canChangeCampaignStatus(campaign.status, "archived") && (
            <Button variant="destructive" icon={<Archive className="size-4" aria-hidden />} onClick={() => setConfirm("archived")}>
              Archive
            </Button>
          )}
          {campaign.status === "archived" && <Notice tone="na">{DISABLED.campaignArchived}</Notice>}
        </div>
      </Card>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "archived" ? "Archive campaign" : confirm === "locked" ? "Lock campaign" : "Unlock campaign"}
        body={
          confirm === "archived"
            ? CONFIRM.archiveCampaign(campaign.name)
            : confirm === "locked"
              ? `Lock ${campaign.name}? New versions, submissions and releases pause until it is unlocked; reviews continue.`
              : `Unlock ${campaign.name}? Uploads, submissions and releases resume.`
        }
        confirmLabel={confirm === "archived" ? "Archive" : confirm === "locked" ? "Lock" : "Unlock"}
        variant={confirm === "archived" ? "destructive" : "primary"}
        isSubmitting={status.isPending}
        error={status.error}
        onConfirm={() => confirm && status.mutate(confirm)}
        onCancel={() => {
          setConfirm(null);
          status.reset();
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Members & invitations

function MembersTab({ campaign, readOnly }: { campaign: Campaign; readOnly: boolean }) {
  const invalidate = useInvalidate();
  const toast = useToast();
  const members = useQuery({ queryKey: ["campaigns", "members", campaign.id], queryFn: () => api.listCampaignMembers(campaign.id) });
  const [email, setEmail] = useState("");
  const [roles, setRoles] = useState<Role[]>(["maker"]);
  const [edits, setEdits] = useState<Record<string, Role[]>>({});
  const invite = useMutation({
    mutationFn: () => api.inviteMember(campaign.id, { email, roles }),
    onSuccess: async () => {
      setEmail("");
      await invalidate(["campaigns", "history"]);
    },
  });
  const update = useMutation({
    mutationFn: ({ userId, roles }: { userId: string; roles: Role[] }) => api.updateMemberRoles(campaign.id, userId, roles),
    onSuccess: async (m) => {
      setEdits(({ [m.userId]: _, ...rest }) => rest);
      await invalidate(["campaigns", "auth", "history", "review", "release"]);
      toast(m.roles.length ? `Roles of ${m.displayName} saved` : `${m.displayName} removed from the campaign`);
    },
  });
  const adminCount = (members.data ?? []).filter((m) => m.roles.includes("admin")).length;
  const toggle = (list: Role[], r: Role, on: boolean) => (on ? [...new Set([...list, r])] : list.filter((x) => x !== r));

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <Card title="Invite a member">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            invite.mutate();
          }}
        >
          <fieldset disabled={readOnly} className="flex flex-col gap-4">
            {invite.error && <ErrorBanner error={invite.error} />}
            <Field label="Email" htmlFor="inv-email" hint={MOCK_MODE ? "Use a fictional @example.com address in the demo. An address containing “bounce” shows a failed email." : "Use a fictional @example.com address in the demo."} required>
              <Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="new.maker@example.com" />
            </Field>
            <fieldset>
              <legend className="text-sm font-medium text-ink-2">Roles</legend>
              <div className="mt-1 flex flex-wrap gap-4">
                {ROLES.map((r) => (
                  <Checkbox key={r} label={ROLE_LABEL[r]} checked={roles.includes(r)} onChange={(e) => setRoles((x) => toggle(x, r, e.target.checked))} />
                ))}
              </div>
            </fieldset>
            <div>
              <Button type="submit" variant="primary" icon={<UserPlus className="size-4" aria-hidden />} loading={invite.isPending} disabled={!email || roles.length === 0}>
                Send invitation
              </Button>
            </div>
          </fieldset>
          {invite.data && (
            <div className="rounded-lg border border-line bg-canvas p-3">
              <CopyableLinkField
                label={`Invitation link for ${invite.data.invitation.email} (copy if email fails)`}
                url={invite.data.inviteUrl}
                expiresAt={invite.data.invitation.expiresAt}
                emailStatus={invite.data.invitation.emailStatus}
                onCopy={() => toast("Link copied to clipboard")}
              />
            </div>
          )}
        </form>
      </Card>

      <Card title="Current members" padded={false}>
        {members.isPending ? (
          <div className="p-4">
            <LoadingBlock rows={4} />
          </div>
        ) : (
          <ul className="divide-y divide-matte">
            {(members.data ?? []).map((m) => {
              const draft = edits[m.userId] ?? m.roles;
              const dirty = draft.join() !== m.roles.join();
              const lastAdmin = m.roles.includes("admin") && adminCount === 1;
              const adminHint = lastAdmin ? DISABLED.lastAdmin : m.userId === campaign.ownerId
                ? "Transfer campaign ownership before removing the owner's Admin role." : undefined;
              return (
                <li key={m.userId} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{m.displayName}</p>
                    <p className="text-xs text-muted">
                      {m.email} · since {sgtDate(m.grantedAt)}
                    </p>
                  </div>
                  <fieldset disabled={readOnly} className="flex flex-wrap items-center gap-3">
                    <legend className="sr-only">Roles of {m.displayName}</legend>
                    {ROLES.map((r) => (
                      <Checkbox
                        key={r}
                        label={ROLE_LABEL[r]}
                        checked={draft.includes(r)}
                        disabled={r === "admin" && Boolean(adminHint)}
                        title={r === "admin" ? adminHint : undefined}
                        onChange={(e) => setEdits((x) => ({ ...x, [m.userId]: toggle(draft, r, e.target.checked) }))}
                      />
                    ))}
                    <Button size="sm" variant={dirty ? "primary" : "secondary"} disabled={!dirty} loading={update.isPending && update.variables?.userId === m.userId} onClick={() => update.mutate({ userId: m.userId, roles: draft })}>
                      {dirty && draft.length === 0 ? "Remove" : "Save"}
                    </Button>
                  </fieldset>
                  {adminHint && <p className="text-xs text-muted sm:hidden">{adminHint}</p>}
                </li>
              );
            })}
          </ul>
        )}
        {update.error && (
          <div className="p-4">
            <ErrorBanner error={update.error} onDismiss={() => update.reset()} />
          </div>
        )}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Rule packs per channel

function PacksTab({ campaign, readOnly }: { campaign: Campaign; readOnly: boolean }) {
  const invalidate = useInvalidate();
  const toast = useToast();
  const mappings = useQuery({ queryKey: ["campaigns", "packs", campaign.id], queryFn: () => api.listCampaignPacks(campaign.id) });
  const packs = useQuery({ queryKey: ["rules", "packs"], queryFn: () => api.listRulePacks() });
  const set = useMutation({
    mutationFn: ({ channel, packId }: { channel: Channel; packId: string }) => api.setCampaignPack(campaign.id, channel, packId),
    onSuccess: async (m) => {
      await invalidate(["campaigns", "history"]);
      toast(`${m.channel} now uses ${m.packCode}@${m.packVersion}`);
    },
  });
  if (mappings.isPending || packs.isPending) return <LoadingBlock rows={5} />;
  return (
    <Card title="Rule pack per channel">
      <p className="mb-4 text-sm text-ink-2">
        Only published packs for market {campaign.market} that cover the channel can be mapped. A change applies to versions submitted afterwards; scored versions keep their pack.
      </p>
      {set.error && <ErrorBanner error={set.error} className="mb-3" onDismiss={() => set.reset()} />}
      <ul className="divide-y divide-matte rounded-lg border border-line">
        {CHANNELS.map((ch) => {
          const m = mappings.data?.find((x) => x.channel === ch);
          const current = packs.data?.find((p) => p.id === m?.packId);
          const options = (packs.data ?? []).filter((p) => p.status === "published" && p.market === campaign.market && p.channels.includes(ch));
          return (
            <li key={ch} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
              <span className="w-20 font-medium capitalize">{ch}</span>
              <span className="flex flex-1 flex-wrap items-center gap-2 text-sm">
                {m ? (
                  <>
                    <span className="font-mono text-xs">
                      {m.packCode}@{m.packVersion}
                    </span>
                    {current && <PackStatusBadge status={current.status} />}
                    {current?.status === "revoked" && <span className="text-xs text-fail-text">Revoked — submissions on this channel are refused until you map another pack.</span>}
                  </>
                ) : (
                  <span className="text-review-text">No pack mapped — Submit is refused on this channel.</span>
                )}
              </span>
              <Select
                aria-label={`Pack for ${ch}`}
                className="sm:w-64"
                disabled={readOnly || set.isPending}
                value=""
                onChange={(e) => e.target.value && set.mutate({ channel: ch, packId: e.target.value })}
              >
                <option value="">{m ? "Change pack…" : "Map a pack…"}</option>
                {options.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id === m?.packId}>
                    {p.code}@{p.version}
                  </option>
                ))}
              </Select>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// ------------------------------------------------------------------ Allowed marks

function markState(m: AllowedMark): "valid" | "expired" | "future" {
  const now = Date.now();
  if (new Date(m.validUntil).getTime() < now) return "expired";
  if (new Date(m.validFrom).getTime() > now) return "future";
  return "valid";
}

const MARK_FILE_TYPE = "Only PNG or JPG is accepted; SVG is refused.";

function MarksTab({ campaign, readOnly }: { campaign: Campaign; readOnly: boolean }) {
  const invalidate = useInvalidate();
  const toast = useToast();
  const marks = useQuery({ queryKey: ["campaigns", "marks", campaign.id], queryFn: () => api.listAllowedMarks(campaign.id) });
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState<AllowedMark | null>(null);
  const today = toDateInput(new Date().toISOString());
  const [endDate, setEndDate] = useState(today);
  const blank = { label: "", ownerName: "", permissionRef: "", validFrom: today, validUntil: "", channels: [] as Channel[] };
  const [form, setForm] = useState(blank);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      if (!file) throw new ApiRequestError("VALIDATION_FAILED", "Choose the reference image.");
      const mime = await sniffMime(file);
      if (mime !== "image/png" && mime !== "image/jpeg") throw new ApiRequestError("FILE_TYPE", MARK_FILE_TYPE);
      const input = {
        ...form,
        file,
        fileName: file.name,
        mime,
        sha256: await sha256File(file),
        validFrom: startOfSgtDay(form.validFrom),
        validUntil: endOfSgtDay(form.validUntil),
      };
      return api.createAllowedMark(campaign.id, input);
    },
    onSuccess: async (m) => {
      await invalidate(["campaigns", "history", "release"]);
      toast(`Allowed mark ${m.label} added`);
      setAdding(false);
    },
  });
  const end = useMutation({
    mutationFn: () => api.endAllowedMark(campaign.id, ending!.id, endOfSgtDay(endDate)),
    onSuccess: async () => {
      await invalidate(["campaigns", "history", "release"]);
      toast("Mark validity ended");
      setEnding(null);
    },
  });

  // The dialog always opens empty: what was typed for the last mark is not the next one's.
  const openAdd = () => {
    setForm(blank);
    setFile(null);
    setFileError(null);
    create.reset();
    setAdding(true);
  };
  const latestPick = useRef(0);
  const pickFile = async (f: File | null) => {
    const pick = ++latestPick.current;
    setFile(null);
    setFileError(null);
    if (!f) return;
    if (f.size > UPLOAD_LIMITS.markBytes) return setFileError("The image is larger than 5 MB.");
    const mime = await sniffMime(f);
    if (pick !== latestPick.current) return; // another file was chosen meanwhile
    if (mime !== "image/png" && mime !== "image/jpeg") return setFileError(MARK_FILE_TYPE);
    setFile(f);
  };

  return (
    <Card
      title="Allowed third-party marks"
      actions={
        !readOnly && (
          <Button size="sm" variant="primary" icon={<ImagePlus className="size-4" aria-hidden />} onClick={openAdd}>
            Add mark
          </Button>
        )
      }
      padded={false}
    >
      <p className="px-4 pt-3 text-sm text-ink-2">Check 01 receives only marks valid for the version's channel on the scoring date; release gate 6 checks validity again on the release date. Marks are never deleted.</p>
      {marks.isPending ? (
        <div className="p-4">
          <LoadingBlock rows={3} />
        </div>
      ) : (marks.data ?? []).length === 0 ? (
        <div className="p-4">
          <EmptyState title="No allowed marks" body="Add a partner logo with its permission reference before artwork uses it." />
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-matte">
          {marks.data!.map((m) => {
            const st = markState(m);
            return (
              <li key={m.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {m.label} <span className="text-sm font-normal text-muted">· {m.ownerName}</span>
                  </p>
                  <p className="text-xs text-muted">
                    {m.channels.join(", ")} · {sgtDate(m.validFrom)} → {sgtDate(m.validUntil)} · permission {m.permissionRef} · <span className="font-mono">{m.fileName}</span>
                  </p>
                </div>
                <span
                  className={
                    st === "valid" ? "text-sm font-medium text-pass-text" : st === "expired" ? "text-sm font-medium text-fail-text" : "text-sm font-medium text-review-text"
                  }
                >
                  {st === "valid" ? "Valid" : st === "expired" ? "Expired" : "Not yet valid"}
                </span>
                {!readOnly && st !== "expired" && (
                  <Button size="sm" onClick={() => setEnding(m)}>
                    End validity early
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={adding}
        onOpenChange={setAdding}
        title="Add allowed mark"
        width={560}
        footer={
          <>
            <Button onClick={() => setAdding(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={create.isPending}
              disabled={!file || !form.label || !form.ownerName || !form.permissionRef || !form.validUntil || form.channels.length === 0}
              onClick={() => create.mutate()}
            >
              Add mark
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {create.error && <ErrorBanner error={create.error} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Label" htmlFor="m-label" required>
              <Input id="m-label" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="PayNow logo" />
            </Field>
            <Field label="Owner" htmlFor="m-owner" required>
              <Input id="m-owner" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="Fictional partner" />
            </Field>
          </div>
          <Field label="Reference image (PNG or JPG, ≤ 5 MB; SVG refused)" htmlFor="m-file" error={fileError} required>
            <Input
              id="m-file"
              type="file"
              accept="image/png,image/jpeg"
              className="pt-1.5"
              onChange={(e) => void pickFile(e.target.files?.[0] ?? null)}
            />
          </Field>
          <fieldset>
            <legend className="text-sm font-medium text-ink-2">Channels *</legend>
            <div className="mt-1 flex flex-wrap gap-4">
              {CHANNELS.map((c) => (
                <Checkbox
                  key={c}
                  label={c}
                  checked={form.channels.includes(c)}
                  onChange={(e) => setForm({ ...form, channels: e.target.checked ? [...form.channels, c] : form.channels.filter((x) => x !== c) })}
                />
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Valid from (SGT)" htmlFor="m-from" required>
              <Input id="m-from" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
            </Field>
            <Field label="Valid until (SGT)" htmlFor="m-until" required>
              <Input id="m-until" type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
            </Field>
          </div>
          <Field label="Permission reference" htmlFor="m-perm" hint="Contract or email reference proving the right to use the mark." required>
            <Input id="m-perm" value={form.permissionRef} onChange={(e) => setForm({ ...form, permissionRef: e.target.value })} placeholder="PERM-2026-014" />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={ending !== null}
        title="End mark validity early"
        body={`End the validity of “${ending?.label ?? ""}”? Approved versions that rely on it will be blocked at release (gate 6). The mark stays in history.`}
        confirmLabel="End validity"
        variant="destructive"
        isSubmitting={end.isPending}
        error={end.error}
        onConfirm={() => end.mutate()}
        onCancel={() => {
          setEnding(null);
          end.reset();
        }}
      >
        <Field label="Last valid day (SGT)" htmlFor="end-date">
          <Input id="end-date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        {ending && <p className="mt-2 text-xs text-muted">Currently valid until {sgtDateTime(ending.validUntil, false)}.</p>}
      </ConfirmDialog>
    </Card>
  );
}

// ------------------------------------------------------------------ page

export function CampaignSettingsPage() {
  const { campaignId = "" } = useParams();
  const me = useMe();
  const [tab, setTab] = useState<Tab>("details");
  const rolesEnabled = useFlag("roles.enabled");
  const q = useQuery({ queryKey: ["campaigns", "overview", campaignId, {}], queryFn: () => api.getCampaignOverview(campaignId) });
  if (!can(me, "campaign.manage", campaignId)) return <Navigate to="/403" replace />;
  if (q.isPending) return <LoadingBlock rows={6} />;
  if (q.error) return <QueryError error={q.error} />;
  const campaign = q.data.campaign;
  const readOnly = campaign.status === "archived";
  const activeTab = tab === "members" && !rolesEnabled ? "details" : tab;
  return (
    <div>
      <CampaignHeader campaign={campaign} me={me} crumbs={[{ label: "Home", to: "/" }, { label: campaign.name, to: `/campaigns/${campaign.id}` }, { label: "Settings" }]} />
      <div className="mb-5">
        <Tabs
          label="Settings sections"
          value={activeTab}
          onChange={setTab}
          items={[
            { value: "details", label: "Details & status" },
            ...(rolesEnabled ? [{ value: "members" as const, label: "Members & invites" }] : []),
            { value: "packs", label: "Rule packs" },
            { value: "marks", label: "Allowed marks" },
          ]}
        />
      </div>
      {activeTab === "details" && <DetailsTab campaign={campaign} readOnly={readOnly} />}
      {activeTab === "members" && <MembersTab campaign={campaign} readOnly={readOnly} />}
      {activeTab === "packs" && <PacksTab campaign={campaign} readOnly={readOnly} />}
      {activeTab === "marks" && <MarksTab campaign={campaign} readOnly={readOnly} />}
    </div>
  );
}
