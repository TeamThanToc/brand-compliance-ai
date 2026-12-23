// Data-access contract matching Project_Docs/UX-UI.md §6.6.
// Pages call these methods; UI components receive typed props only and never import fixtures directly.
import type {
  AiUsageStatusResponse,
  AllowedMark,
  Asset,
  AssetVersion,
  AssetWithVersionsResponse,
  AuditEvent,
  AuditOutcome,
  Band,
  Campaign,
  CampaignMember,
  CampaignOverviewResponse,
  CampaignPackMapping,
  CampaignStatus,
  Channel,
  CheckType,
  Claim,
  Decision,
  DecisionKind,
  DeepHealthResponse,
  EmailStatus,
  EscalationItem,
  Guideline,
  GuidelineKind,
  Intent,
  Invitation,
  InvitationRead,
  Notification,
  OverrideRateAnalyticsResponse,
  ReleaseCandidateItem,
  ReleaseListItem,
  ReleaseRecord,
  ReviewQueueItem,
  Role,
  Rule,
  RuleAppliesTo,
  RulePack,
  RuleSeverity,
  ScoringProgressResponse,
  SessionUser,
  User,
  VersionComparisonResponse,
  VersionDetailResponse,
  VersionStatus,
} from "@bcai/contracts";

export interface DataAccessClient {
  // Auth & Invitations (SCR-01, SCR-02, SCR-03, SCR-25)
  getSession(): Promise<SessionUser | null>;
  signIn(input: { email: string; password: string }): Promise<SessionUser>;
  signOut(): Promise<void>;
  getInvitation(token: string): Promise<InvitationRead>;
  /** A new account sends a name and password; an existing account, signed in as the invited email, sends neither (ADR-067). */
  acceptInvitation(input: { token: string; displayName?: string; password?: string }): Promise<SessionUser>;
  validateResetToken(token: string): Promise<{ valid: boolean; emailMasked: string; expiresAt: string }>;
  resetPassword(input: { token: string; password: string }): Promise<void>;

  // Campaigns (SCR-04, SCR-05, SCR-06)
  listCampaigns(): Promise<Campaign[]>;
  createCampaign(input: {
    name: string;
    ownerId: string;
    reviewDeadline?: string | null;
    endsAt: string;
  }): Promise<Campaign>;
  getCampaignOverview(
    campaignId: string,
    filters?: { status?: VersionStatus; channel?: Channel; band?: Band; search?: string }
  ): Promise<CampaignOverviewResponse>;
  updateCampaign(
    campaignId: string,
    input: {
      name?: string;
      ownerId?: string;
      reviewDeadline?: string | null;
      endsAt?: string;
      status?: CampaignStatus;
    }
  ): Promise<Campaign>;
  listCampaignMembers(campaignId: string): Promise<CampaignMember[]>;
  inviteMember(
    campaignId: string,
    input: { email: string; roles: Role[] }
  ): Promise<{ invitation: Invitation; inviteUrl: string }>;
  updateMemberRoles(campaignId: string, userId: string, roles: Role[]): Promise<CampaignMember>;
  listCampaignPacks(campaignId: string): Promise<CampaignPackMapping[]>;
  setCampaignPack(campaignId: string, channel: Channel, packId: string): Promise<CampaignPackMapping>;
  listAllowedMarks(campaignId: string): Promise<AllowedMark[]>;
  createAllowedMark(
    campaignId: string,
    input: {
      label: string;
      ownerName: string;
      fileName: string;
      mime: "image/png" | "image/jpeg";
      sha256: string;
      channels: Channel[];
      validFrom: string;
      validUntil: string;
      permissionRef: string;
    }
  ): Promise<AllowedMark>;
  endAllowedMark(campaignId: string, markId: string, validUntil: string): Promise<AllowedMark>;

  // Assets, Versions & Claims (SCR-05, SCR-07, SCR-08, SCR-09, SCR-10, SCR-11)
  createAsset(campaignId: string, input: { name: string; requestKey?: string }): Promise<Asset>;
  getAssetWithVersions(campaignId: string, assetId: string): Promise<AssetWithVersionsResponse>;
  uploadVersion(
    assetId: string,
    input: {
      fileName: string;
      mime: "image/png" | "image/jpeg" | "application/pdf";
      sizeBytes: number;
      pageCount: number;
      sha256: string;
      idempotencyKey: string;
    }
  ): Promise<AssetVersion>;
  getVersionDetail(versionId: string): Promise<VersionDetailResponse>;
  getVersionFileUrl(
    versionId: string,
    kind?: "inline" | "attachment"
  ): Promise<{ url: string; expiresAt: string }>;
  updateSubmissionRecord(
    versionId: string,
    input: {
      channel: Channel;
      intent: Intent;
      caption?: string | null;
      landingUrl?: string | null;
    }
  ): Promise<AssetVersion>;
  addClaim(
    versionId: string,
    input: {
      text: string;
      sourceRef: string;
      sourceFileName?: string | null;
      limits?: string | null;
      validUntil?: string | null;
      location?: string | null;
    }
  ): Promise<Claim>;
  updateClaim(
    versionId: string,
    claimId: string,
    input: Partial<Omit<Claim, "id" | "displayId" | "versionId">>
  ): Promise<Claim>;
  deleteClaim(versionId: string, claimId: string): Promise<void>;
  /** `measurements` are what this browser measured in the artwork (ADR-071); the prototype ignores them. */
  submitVersion(
    versionId: string,
    idempotencyKey: string,
    measurements?: { rule: string; band: "fail" | "review"; evidence: string; page: number }[],
  ): Promise<AssetVersion>;
  discardDraft(versionId: string, reason?: string): Promise<AssetVersion>;
  getScoringProgress(versionId: string): Promise<ScoringProgressResponse>;
  retryScoring(versionId: string): Promise<AssetVersion>;
  getVersionComparison(versionId: string): Promise<VersionComparisonResponse>;

  // Review & Escalations (SCR-12, SCR-13, SCR-14, SCR-23)
  listReviewQueue(filters?: {
    campaignId?: string;
    channel?: Channel;
    band?: Band;
    escalatedOnly?: boolean;
  }): Promise<ReviewQueueItem[]>;
  submitDecision(
    versionId: string,
    input: {
      kind: DecisionKind;
      expectedStatus: VersionStatus;
      idempotencyKey: string;
      checkType?: CheckType;
      toBand?: "pass" | "review";
      comment?: string;
      evidenceFileName?: string;
      tickedManualFindingIds?: string[];
      confirmedRuleCodes?: string[];
    }
  ): Promise<Decision>;
  listEscalations(): Promise<EscalationItem[]>;
  getOverrideRateAnalytics(filters?: {
    campaignId?: string;
    days?: number;
  }): Promise<OverrideRateAnalyticsResponse>;

  // Release (SCR-15, SCR-16)
  listReleaseCandidates(): Promise<ReleaseCandidateItem[]>;
  /** Released list on SCR-15: releases of the campaigns the reader is admin of (all for an org admin). */
  listReleases(): Promise<ReleaseListItem[]>;
  releaseVersion(versionId: string, idempotencyKey: string): Promise<ReleaseRecord>;
  getReleaseDetail(releaseId: string): Promise<ReleaseRecord>;

  // History & Notifications (SCR-17, SCR-18, SCR-19)
  listVersionHistory(versionId: string): Promise<AuditEvent[]>;
  listCampaignActivity(
    campaignId: string,
    filters?: {
      actorId?: string;
      action?: string;
      outcome?: AuditOutcome;
      assetId?: string;
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    }
  ): Promise<{ items: AuditEvent[]; total: number; page: number; pageSize: number }>;
  listNotifications(): Promise<{ items: Notification[]; unreadCount: number }>;
  markNotificationRead(notificationId: string): Promise<Notification>;

  // Guidelines, Rules & Rule Packs (SCR-20, SCR-21, SCR-22)
  listGuidelines(): Promise<Guideline[]>;
  uploadGuideline(input: {
    code: string;
    title: string;
    versionLabel: string;
    kind: GuidelineKind;
    language: "vi" | "en";
    fileName: string;
    pageCount: number;
    sha256: string;
    pageTexts: string[];
  }): Promise<Guideline>;
  listGuidelineRules(guidelineId: string): Promise<{ guideline: Guideline; rules: Rule[] }>;
  updateRuleDraft(
    ruleId: string,
    input: {
      standardText?: string;
      checkType?: CheckType;
      appliesTo?: RuleAppliesTo;
      channels?: Channel[];
      intents?: Intent[];
      severity?: RuleSeverity;
      overridable?: boolean;
      needsManual?: boolean;
    }
  ): Promise<Rule>;
  approveRule(
    ruleId: string,
    input: {
      checkType: CheckType;
      appliesTo: RuleAppliesTo;
      channels: Channel[];
      intents: Intent[];
      severity: RuleSeverity;
      overridable: boolean;
      needsManual: boolean;
    }
  ): Promise<Rule>;
  retireRule(ruleId: string): Promise<Rule>;
  listRulePacks(): Promise<RulePack[]>;
  publishRulePack(input: {
    code: string;
    version: string;
    market: "SG";
    channels: Channel[];
    validFrom: string;
    validUntil?: string | null;
    ruleIds: string[];
    qaCaseRefs: string[];
  }): Promise<RulePack>;
  revokeRulePack(packId: string, reason: string): Promise<RulePack>;

  // Operations & Org Admin Users (SCR-24, SCR-25)
  getAiUsageStatus(): Promise<AiUsageStatusResponse>;
  runDeepHealthCheck(): Promise<DeepHealthResponse>;
  listUsers(): Promise<User[]>;
  issuePasswordResetLink(
    userId: string
  ): Promise<{ resetUrl: string; expiresAt: string; emailStatus: EmailStatus }>;
}
