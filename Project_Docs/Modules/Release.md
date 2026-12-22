# Module 4 — Admin approval and print release

**Codes:** FR-REL-01 … 07 · **Status:** v0.2 (Stage 4, 2026-12-07) · **Source:** PRD §6 Module 4 · `Architecture.md` §8 · ADR-011, 031, 032, 034, 038, 042
Related: `UseCase.md` UC-07 … UC-09, `Data.md` §3.5, `Cybersecurity.md` T4.

---

## FR-REL-01 Release list

**Description:** A campaign Admin sees approved versions waiting for release, with a preview of the gates.

**Details**
- Lists `approved` versions in campaigns where the user is Admin, with approval id, approving Checker, approval date and a gate preview (each gate shown as passing or failing, recomputed when the list loads).
- Versions the user prepared or approved are shown but their actions are disabled with the reason.
- Superseded versions (ADR-043) are listed with the label **Superseded** and gate 2 failing; the Admin can still try to release (the attempt is blocked and recorded, WF-03) or reject them to close them (FR-REL-07).

**Acceptance criteria**
- **AC-REL-01.1** · integration — Given an approved v2 whose asset now has v3, when the Admin opens the release list, then v2 shows gate 2 "not the latest version" as failing.

**Links:** UC-07, UC-08 · Slice 4 · ADR-043 · Screen: SCR-04, SCR-15

## FR-REL-02 Release a version

**Description:** An Admin releases an approved version; every release gate is checked at that moment.

**Details**
- Gates, all re-checked inside one transaction with row locks on version and asset (ADR-032): (1) status `approved`; (2) the asset's latest version, that is, the highest-numbered version not `discarded` (ADR-043); (3) the file store's stored checksum equals the hash recorded at upload; (4) campaign `active` and the current Singapore time is not past its end date; (5) the pack used by every run is not revoked; (6) every allowed mark relied on by Check 01 is within its validity; (7) the releaser is a campaign Admin who is neither the preparer nor the approving Checker.
- Gate 6 reads the marks relied on from the latest Check 01 result (`check_result.marks_relied_on`: the allowed marks whose label the model returned as `matched_allowed_mark`; a returned label that names no mark given to the model counts as every mark given). A result scored before this was recorded (the column is null) counts every allowed mark given to Check 01: same campaign, the version's channel, added and valid when the result was written (KEM, 2026-12-21, bug report item 6).
- All gates are evaluated; a failure answers `GATE_BLOCKED` with the list of failing gates, writes a `blocked` history row with them, and releases nothing (FR-REL-03).
- Success: release `REL-…` with its manifest (FR-REL-04), version `released` and locked (FR-REL-06), export created (FR-REL-05), notifications sent (FR-NOTIF-01, 02).
- Idempotent: a repeat with the same key returns the same release. Two Admins releasing at once produce one release.

**Acceptance criteria**
- **AC-REL-02.1** · integration — Given an approved latest version with every gate passing, when a third person who is Admin releases it, then one `REL-…` exists and the version is `released`.
- **AC-REL-02.2** · db — Given two release requests for the same version at the same moment, when both run, then exactly one release row exists.
- **AC-REL-02.3** · unit — Given each gate failing on its own, when the gates are evaluated, then exactly that gate is reported and the release is refused.
- **AC-REL-02.4** · integration — Given the file store's checksum differs from the recorded hash (ADR-064), when release is attempted, then it is blocked on gate 3.

**Links:** UC-07, UC-08 · Slice 4 · Data: `release` · ADR-032, 034 · NF-OP-07, NF-OP-08 · Screen: SCR-15

## FR-REL-03 Blocked releases are recorded and explained

**Description:** A refused release tells the Admin which gate failed and leaves a trace.

**Details**
- The Admin sees each failing gate in plain words (for example "v3 exists; only the latest version can be released", "campaign ended on 30 Nov 2026 (Singapore time)").
- A `release_blocked` history row stores the failing gates, the actor and the version.

**Acceptance criteria**
- **AC-REL-03.1** · e2e — Given v2 approved and v3 uploaded later, when the Admin tries to release v2, then it is blocked, the message names gate 2, and the history shows the blocked attempt (WF-03, ADR-043).
- **AC-REL-03.2** · e2e — Given an approved version and a campaign whose end date passed after approval, when release is attempted, then the approval is kept and the release is blocked on gate 4 (WF-04).
- **AC-REL-03.3** · integration — Given the approving Checker also holds the Admin role, when they release that version, then it is blocked on gate 7 with `SEPARATION_OF_DUTIES`.

**Links:** UC-08 · Slice 4 · NF-OP-08 · Screen: SCR-15, SCR-17

## FR-REL-04 Release manifest

**Description:** Every release writes a manifest that identifies exactly what was released and why.

**Details**
- Fields: release id, campaign (id, name), asset (`AS-…`, name), version number, file SHA-256, MIME type and size, approval id and approving Checker, pack code and version per check, model id and prompt version per check, final band per check and overall, released by, released at (UTC and Singapore time).
- Stored immutably with the release.

**Acceptance criteria**
- **AC-REL-04.1** · integration — Given a successful release, when its manifest is read, then every field above is present and the hash equals the version's recorded hash.

**Links:** UC-07 · Slice 4 · Data: `release.manifest` · Screen: SCR-16

## FR-REL-05 Export package

**Description:** The export is what the print vendor receives.

**Details**
- Three files: the released file, the manifest as JSON, and a readable HTML summary of the manifest and the decisions. Stored under `exports/{release}/`; downloaded through short-lived links by Admins; the campaign owner receives a link.
- No compression step in the Worker (CPU limit).

**Acceptance criteria**
- **AC-REL-05.1** · integration — Given a release, when its export is opened, then the three files are available and the released file's SHA-256 equals the manifest's hash.

**Links:** UC-07 · Slice 7 · Screen: SCR-16

## FR-REL-06 Lock after release

**Description:** A released version can no longer change.

**Details**
- No decisions, runs, submission edits or second releases on a released version (database trigger). Its file stays available.

**Acceptance criteria**
- **AC-REL-06.1** · db — Given a released version, when a decision, a run or an edit is inserted directly in SQL, then the database refuses it.

**Links:** UC-07 · Slice 4 · Data §4 · Screen: SCR-16

## FR-REL-07 Admin rejects an approved version

**Description:** Instead of releasing, an Admin may reject an approved version with a reason (ADR-038).

**Details**
- Who: a campaign Admin who is not the preparer. Reason required (≥ 10 characters).
- The version becomes `rejected` (final); the decision is recorded; the preparer is notified in the app and by email and can upload a new version.

**Acceptance criteria**
- **AC-REL-07.1** · integration — Given an approved version, when an Admin rejects it with a reason, then it is `rejected`, a reject decision by that Admin exists, and the Maker can start the next version.
- **AC-REL-07.2** · integration — Given the preparer holds the Admin role, when they reject their own approved version, then it is refused with `SEPARATION_OF_DUTIES`.
- **AC-REL-07.3** · integration — Given no reason, when the Admin rejects, then it is refused with `VALIDATION_FAILED`.

**Links:** UC-09 · Slice 4 · ADR-038 · Screen: SCR-15
