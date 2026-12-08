// Owner: M4 (Ownership.md). Unit tests of the history row rules (FR-HIST-01).
import { describe, expect, it } from "vitest";
import fixtureEvents from "../../../../fixtures/data/audit-events.json";
import { AUDIT_ACTIONS, VERSION_ACTIONS } from "./actions.js";
import { AuditEventError, SYSTEM_ACTOR, buildAuditRow, isAboutVersion, type AuditContext, type AuditEventInput } from "./event.js";

const HASH = "a".repeat(64);
const checker: AuditContext = { actor: { userId: "usr_chen", roles: ["checker"] }, requestId: "req-00000001" };
const version = { campaignId: "cmp_q1", assetId: "ast_101", versionId: "ver_101_3" };

describe("FR-HIST-01 history row rules", () => {
  it("AC-HIST-01.1 builds one row with the action, the actor, the request id and every id given", () => {
    const row = buildAuditRow(checker, {
      action: "VERSION_APPROVED",
      ...version,
      fileSha256: HASH,
      runId: "run_9",
      packRef: "NF-PACK-SG-DIGITAL@1.0.0",
      decisionId: "dec_4",
      detail: { approvalRef: "APR-013" },
    });
    expect(row).toEqual({
      actorId: "usr_chen",
      actorRoles: ["checker"],
      action: "VERSION_APPROVED",
      outcome: "ok",
      reason: null,
      campaignId: "cmp_q1",
      assetId: "ast_101",
      versionId: "ver_101_3",
      fileSha256: HASH,
      runId: "run_9",
      packRef: "NF-PACK-SG-DIGITAL@1.0.0",
      decisionId: "dec_4",
      releaseId: null,
      detail: { approvalRef: "APR-013" },
      requestId: "req-00000001",
    });
  });

  it("AC-HIST-01.1 records a denied or blocked attempt only with its reason", () => {
    const denied = buildAuditRow(checker, { action: "DECISION_APPROVE", outcome: "denied", reason: "SEPARATION_OF_DUTIES: own version", ...version });
    expect(denied).toMatchObject({ outcome: "denied", reason: "SEPARATION_OF_DUTIES: own version", action: "DECISION_APPROVE" });
    expect(() => buildAuditRow(checker, { action: "RELEASE_BLOCKED", outcome: "blocked", ...version })).toThrow(AuditEventError);
    expect(() => buildAuditRow(checker, { action: "RELEASE_BLOCKED", outcome: "blocked", reason: "  ", ...version })).toThrow(AuditEventError);
  });

  it("AC-HIST-01.1 writes the system actor as no user with the system role", () => {
    const row = buildAuditRow({ actor: SYSTEM_ACTOR, requestId: "req-worker-1" }, { action: "RUN_SUCCEEDED", ...version, runId: "run_9" });
    expect(row.actorId).toBeNull();
    expect(row.actorRoles).toEqual(["system"]);
    expect(() => buildAuditRow({ actor: { userId: null, roles: ["admin"] }, requestId: "r-1" }, { action: "ASSET_CREATED" })).toThrow(AuditEventError);
  });

  it("AC-HIST-01.1 records a refused person who holds no role in the campaign", () => {
    const row = buildAuditRow({ actor: { userId: "usr_out", roles: [] }, requestId: "r-1" }, { action: "ACTIVITY_VIEW", outcome: "denied", reason: "FORBIDDEN: not a member", campaignId: "cmp_q1" });
    expect(row).toMatchObject({ actorId: "usr_out", actorRoles: [], outcome: "denied" });
  });

  it("AC-HIST-01.1 refuses a row without a request id or with a malformed action", () => {
    expect(() => buildAuditRow({ ...checker, requestId: "" }, { action: "ASSET_CREATED" })).toThrow(/request id/);
    for (const action of ["", "asset_created", "ASSET-CREATED", "_ASSET", "A".repeat(65)])
      expect(() => buildAuditRow(checker, { action })).toThrow(AuditEventError);
  });

  it("AC-HIST-01.1 refuses an unknown outcome, a hash that is not SHA-256 and a detail that is not an object", () => {
    expect(() => buildAuditRow(checker, { action: "SIGNED_IN", outcome: "maybe" as never })).toThrow(AuditEventError);
    expect(() => buildAuditRow(checker, { action: "VERSION_UPLOADED", ...version, fileSha256: "ABC" })).toThrow(/SHA-256/);
    expect(() => buildAuditRow(checker, { action: "SIGNED_IN", detail: [] as never })).toThrow(/detail/);
  });

  it("AC-HIST-01.1 stores empty optional ids as null and removes repeated roles", () => {
    const row = buildAuditRow({ actor: { userId: "u", roles: ["maker", "checker", "maker"] }, requestId: "r-1" }, { action: "GUIDELINE_UPLOADED", campaignId: "cmp_q1", assetId: "", reason: " " });
    expect(row).toMatchObject({ assetId: null, reason: null, versionId: null, actorRoles: ["maker", "checker"] });
  });
});

describe("FR-HIST-01 every row about a version carries its version id", () => {
  it("AC-HIST-01.3 refuses a version action without a version id", () => {
    for (const action of VERSION_ACTIONS) {
      expect(() => buildAuditRow(checker, { action, campaignId: "cmp_q1", assetId: "ast_101" }), action).toThrow(/version id/);
      expect(() => buildAuditRow(checker, { action, ...version, fileSha256: HASH, runId: "run_1", decisionId: "dec_1", releaseId: "rel_1" })).not.toThrow();
    }
  });

  it("AC-HIST-01.3 treats a row naming a run, decision, release or file hash as about a version", () => {
    const refs: AuditEventInput[] = [{ runId: "run_1" }, { decisionId: "dec_1" }, { releaseId: "rel_1" }, { fileSha256: HASH }].map((r) => ({ action: "PACK_MAPPED", ...r }));
    for (const input of refs) {
      expect(isAboutVersion(input)).toBe(true);
      expect(() => buildAuditRow(checker, input)).toThrow(/version id/);
    }
    expect(isAboutVersion({ action: "ASSET_CREATED", assetId: "ast_101" })).toBe(false);
    expect(isAboutVersion({ action: "PACK_REVOKED", packRef: "NF-PACK-SG-DIGITAL@1.0.0" })).toBe(false);
  });

  it("AC-HIST-01.3 accepts every demo history row in the fixtures", () => {
    const rejected = (fixtureEvents as Array<AuditEventInput & { id: number; actorId: string; actorRoles: string[]; requestId: string }>).flatMap((e) => {
      const ctx: AuditContext = {
        actor: e.actorId === "system" ? SYSTEM_ACTOR : { userId: e.actorId, roles: e.actorRoles as AuditContext["actor"]["roles"] },
        requestId: e.requestId,
      };
      try {
        buildAuditRow(ctx, e);
        return [];
      } catch (err) {
        return [`#${e.id} ${e.action}: ${(err as Error).message}`];
      }
    });
    expect(rejected).toEqual([]);
  });

  it("lists every action once", () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    for (const a of VERSION_ACTIONS) expect(AUDIT_ACTIONS).toContain(a);
  });
});
