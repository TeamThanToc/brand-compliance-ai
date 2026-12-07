// Owner: M5 (Ownership.md). Prototype stand-in for the campaign routes (FR-CAMP-01 … 06, FR-AUTH-02,
// FR-ROLE-02; SCR-04 … 06). Same guards as SRS.md §2.2; history rows as FR-HIST-01.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import type { CampaignMember, CampaignOverviewItem, CampaignProgressCounts, Channel, Role, VersionStatus } from "@bcai/contracts";
import { DISABLED } from "../../lib/copy";
import type { MockState } from "./db";
import {
  call,
  fail,
  getCampaign,
  isOrgAdmin,
  latestVersion,
  nextId,
  nowIso,
  record,
  requireCampaignRead,
  requireOrgAdmin,
  requireRole,
  requireUser,
  rolesIn,
  userName,
} from "./core";

type Me = ReturnType<typeof requireUser>;

/** Campaign Admin or org admin (campaign management actions, SRS.md §2.2). */
export function requireCampaignManager(s: MockState, u: Me, campaignId: string, action: string): void {
  if (isOrgAdmin(u)) {
    getCampaign(s, campaignId);
    return;
  }
  requireRole(s, u, campaignId, ["admin"], action);
}

function memberOf(s: MockState, campaignId: string, userId: string): CampaignMember {
  const m = s.memberships.find((x) => x.campaignId === campaignId && x.userId === userId);
  const u = s.users.find((x) => x.id === userId);
  if (!m || !u) fail("NOT_FOUND");
  return { userId, displayName: u.displayName, email: u.email, roles: [...m.roles], grantedAt: m.createdAt };
}

function stageOf(status: VersionStatus | null): keyof CampaignProgressCounts | null {
  switch (status) {
    case "draft":
      return "preparing";
    case "scoring":
    case "scoring_failed":
      return "scoring";
    case "in_review":
      return "inReview";
    case "approved":
      return "approved";
    case "released":
      return "released";
    case "rejected":
    case "discarded":
      return "rejectedOrDiscarded";
    default:
      return null;
  }
}

const token = () => `tok_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;

export const campaignsMock: Pick<
  DataAccessClient,
  | "listCampaigns"
  | "createCampaign"
  | "getCampaignOverview"
  | "updateCampaign"
  | "listCampaignMembers"
  | "inviteMember"
  | "updateMemberRoles"
  | "listCampaignPacks"
  | "setCampaignPack"
  | "listAllowedMarks"
  | "createAllowedMark"
  | "endAllowedMark"
> = {
  listCampaigns: () =>
    call((s) => {
      const u = requireUser(s);
      return s.campaigns
        .filter((c) => isOrgAdmin(u) || rolesIn(s, c.id, u.id).length > 0)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }),

  createCampaign: (input) =>
    call((s) => {
      const u = requireUser(s);
      requireOrgAdmin(s, u, "CAMPAIGN_CREATE");
      const name = input.name.trim();
      if (!name) fail("VALIDATION_FAILED", "Enter a campaign name.");
      if (s.campaigns.some((c) => c.status === "active" && c.name.toLowerCase() === name.toLowerCase()))
        fail("VALIDATION_FAILED", "An active campaign already uses this name.");
      const owner = s.users.find((x) => x.id === input.ownerId);
      if (!owner) fail("VALIDATION_FAILED", "Choose an owner.");
      if (input.reviewDeadline && input.reviewDeadline > input.endsAt) fail("VALIDATION_FAILED", "The review deadline must be on or before the end date.");
      const c = {
        id: nextId(s, "cmp"),
        name,
        ownerId: owner.id,
        ownerName: owner.displayName,
        market: "SG" as const,
        reviewDeadline: input.reviewDeadline ?? null,
        endsAt: input.endsAt,
        status: "active" as const,
        createdBy: u.id,
        createdAt: nowIso(),
      };
      s.campaigns.push(c);
      s.memberships.push({ campaignId: c.id, userId: owner.id, roles: ["admin"], grantedBy: u.id, createdAt: nowIso() });
      record(s, u, "CAMPAIGN_CREATED", { campaignId: c.id, detail: { name, ownerId: owner.id, endsAt: c.endsAt } });
      return c;
    }),

  getCampaignOverview: (campaignId, filters) =>
    call((s) => {
      const u = requireUser(s);
      const campaign = requireCampaignRead(s, u, campaignId);
      const counts: CampaignProgressCounts = { preparing: 0, scoring: 0, inReview: 0, approved: 0, released: 0, rejectedOrDiscarded: 0 };
      const items: CampaignOverviewItem[] = [];
      for (const a of s.assets.filter((x) => x.campaignId === campaignId)) {
        // The latest version by number, discarded included, so a discarded draft still shows its state.
        const all = s.versions.filter((v) => v.assetId === a.id).sort((x, y) => y.versionNo - x.versionNo);
        const v = latestVersion(s, a.id) ?? all[0] ?? null;
        const stage = stageOf(v?.status ?? null);
        if (stage) counts[stage] += 1;
        items.push({
          assetId: a.id,
          displayId: a.displayId,
          name: a.name,
          latestVersionId: v?.id ?? null,
          latestVersionNo: v?.versionNo ?? null,
          latestStatus: v?.status ?? null,
          channel: v?.channel ?? null,
          overallBand: v?.overallBand ?? null,
          preparerId: v?.preparedBy ?? null,
          preparerName: v ? userName(s, v.preparedBy) : null,
          lastChangedAt: v?.statusChangedAt ?? a.createdAt,
        });
      }
      const q = filters?.search?.trim().toLowerCase();
      const assets = items
        .filter((i) => !filters?.status || i.latestStatus === filters.status)
        .filter((i) => !filters?.channel || i.channel === filters.channel)
        .filter((i) => !filters?.band || i.overallBand === filters.band)
        .filter((i) => !q || i.name.toLowerCase().includes(q) || i.displayId.toLowerCase().includes(q))
        .sort((x, y) => y.lastChangedAt.localeCompare(x.lastChangedAt));
      return { campaign, counts, assets };
    }),

  updateCampaign: (campaignId, input) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignManager(s, u, campaignId, "CAMPAIGN_UPDATE");
      const c = getCampaign(s, campaignId);
      if (c.status === "archived") fail("INVALID_TRANSITION", DISABLED.campaignArchived);
      const before = { ...c };
      if (input.status && input.status !== c.status) {
        const ok = (c.status === "active" && (input.status === "locked" || input.status === "archived")) || (c.status === "locked" && input.status !== "locked");
        if (!ok) fail("INVALID_TRANSITION");
        c.status = input.status;
      }
      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) fail("VALIDATION_FAILED", "Enter a campaign name.");
        if (s.campaigns.some((x) => x.id !== c.id && x.status === "active" && x.name.toLowerCase() === name.toLowerCase()))
          fail("VALIDATION_FAILED", "An active campaign already uses this name.");
        c.name = name;
      }
      if (input.ownerId !== undefined && input.ownerId !== c.ownerId) {
        if (!rolesIn(s, c.id, input.ownerId).includes("admin")) fail("VALIDATION_FAILED", "The new owner must be an Admin of this campaign.");
        c.ownerId = input.ownerId;
        c.ownerName = userName(s, input.ownerId);
      }
      if (input.reviewDeadline !== undefined) c.reviewDeadline = input.reviewDeadline;
      if (input.endsAt !== undefined) c.endsAt = input.endsAt;
      if (c.reviewDeadline && c.reviewDeadline > c.endsAt) fail("VALIDATION_FAILED", "The review deadline must be on or before the end date.");
      const changed = (Object.keys(input) as (keyof typeof before)[]).filter((k) => before[k] !== c[k]);
      record(s, u, c.status !== before.status ? "CAMPAIGN_STATUS_CHANGED" : "CAMPAIGN_UPDATED", {
        campaignId,
        detail: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: c[k] }])),
      });
      for (const inv of s.invitations) if (inv.campaignId === c.id) inv.campaignName = c.name;
      return c;
    }),

  listCampaignMembers: (campaignId) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignRead(s, u, campaignId);
      return s.memberships
        .filter((m) => m.campaignId === campaignId)
        .map((m) => memberOf(s, campaignId, m.userId))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    }),

  inviteMember: (campaignId, input) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignManager(s, u, campaignId, "MEMBER_INVITE");
      const c = getCampaign(s, campaignId);
      if (c.status === "archived") fail("CAMPAIGN_INACTIVE");
      const email = input.email.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("VALIDATION_FAILED", "Enter a valid email address.");
      if (!input.roles.length) fail("VALIDATION_FAILED", "Choose at least one role.");
      const t = token();
      const invitation = {
        id: nextId(s, "inv"),
        campaignId,
        campaignName: c.name,
        email,
        roles: [...new Set(input.roles)],
        tokenPreview: t,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
        acceptedAt: null,
        revokedAt: null,
        // The demo shows the failure path when the address says so (FR-AUTH-02, AC-AUTH-02.2).
        emailStatus: email.includes("bounce") ? ("failed" as const) : ("sent" as const),
        createdBy: u.id,
        createdAt: nowIso(),
      };
      s.invitations.push(invitation);
      record(s, u, "MEMBER_INVITED", { campaignId, detail: { email, roles: invitation.roles, emailStatus: invitation.emailStatus } });
      return { invitation, inviteUrl: `${location.origin}/invite/${t}` };
    }),

  updateMemberRoles: (campaignId, userId, roles) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignManager(s, u, campaignId, "MEMBER_ROLES_CHANGE");
      const m = s.memberships.find((x) => x.campaignId === campaignId && x.userId === userId);
      if (!m) fail("NOT_FOUND");
      const next = [...new Set<Role>(roles)];
      const admins = s.memberships.filter((x) => x.campaignId === campaignId && x.roles.includes("admin"));
      if (m.roles.includes("admin") && !next.includes("admin") && admins.length === 1) fail("VALIDATION_FAILED", DISABLED.lastAdmin);
      const before = [...m.roles];
      const member = memberOf(s, campaignId, userId);
      if (next.length === 0) s.memberships.splice(s.memberships.indexOf(m), 1);
      else m.roles = next;
      record(s, u, "MEMBER_ROLES_CHANGED", { campaignId, detail: { memberId: userId, memberName: userName(s, userId), from: before, to: next } });
      return { ...member, roles: next };
    }),

  listCampaignPacks: (campaignId) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignRead(s, u, campaignId);
      return s.campaignPacks.filter((m) => m.campaignId === campaignId);
    }),

  setCampaignPack: (campaignId, channel: Channel, packId) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignManager(s, u, campaignId, "PACK_MAPPING_CHANGE");
      const c = getCampaign(s, campaignId);
      const pack = s.rulePacks.find((p) => p.id === packId);
      if (!pack || pack.status !== "published" || pack.market !== c.market || !pack.channels.includes(channel))
        fail("VALIDATION_FAILED", "Only a published pack for this market and channel can be mapped.");
      const existing = s.campaignPacks.find((m) => m.campaignId === campaignId && m.channel === channel);
      const before = existing ? `${existing.packCode}@${existing.packVersion}` : null;
      const mapping = { campaignId, channel, packId, packCode: pack.code, packVersion: pack.version };
      if (existing) Object.assign(existing, mapping);
      else s.campaignPacks.push(mapping);
      record(s, u, "PACK_MAPPED", { campaignId, packRef: `${pack.code}@${pack.version}`, detail: { channel, from: before } });
      return mapping;
    }),

  listAllowedMarks: (campaignId) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignRead(s, u, campaignId);
      return s.allowedMarks.filter((m) => m.campaignId === campaignId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }),

  createAllowedMark: (campaignId, input) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignManager(s, u, campaignId, "MARK_ADD");
      if (!input.permissionRef.trim()) fail("VALIDATION_FAILED", "Enter the permission reference.");
      if (!input.channels.length) fail("VALIDATION_FAILED", "Choose at least one channel.");
      if (input.validUntil <= input.validFrom) fail("VALIDATION_FAILED", "Valid until must be after valid from.");
      const mark = { id: nextId(s, "mrk"), campaignId, ...input, addedBy: u.id, createdAt: nowIso() };
      s.allowedMarks.push(mark);
      record(s, u, "MARK_ADDED", { campaignId, detail: { markId: mark.id, label: mark.label, validUntil: mark.validUntil } });
      return mark;
    }),

  endAllowedMark: (campaignId, markId, validUntil) =>
    call((s) => {
      const u = requireUser(s);
      requireCampaignManager(s, u, campaignId, "MARK_END");
      const mark = s.allowedMarks.find((m) => m.id === markId && m.campaignId === campaignId);
      if (!mark) fail("NOT_FOUND");
      if (validUntil >= mark.validUntil) fail("VALIDATION_FAILED", "A mark's validity can only be ended earlier.");
      const before = mark.validUntil;
      mark.validUntil = validUntil < mark.validFrom ? mark.validFrom : validUntil;
      record(s, u, "MARK_ENDED", { campaignId, detail: { markId, label: mark.label, from: before, to: mark.validUntil } });
      return mark;
    }),
};
