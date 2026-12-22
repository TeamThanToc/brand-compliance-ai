# Module 3 — Maker-Checker review

**Codes:** FR-REVIEW-01 … 10 · **Status:** v0.2 (Stage 4, 2026-12-07) · **Source:** PRD §6 Module 3, §8 · `Architecture.md` §5, §9 · ADR-029, 030, 031, 040, 050, 051
Related: `SRS.md` §2 (roles and separation of duties), `UseCase.md` UC-04 … UC-07, `Data.md` §3.5.

---

## FR-REVIEW-01 Review queue

**Description:** A Checker sees the versions waiting for a decision in the campaigns where they hold the Checker role.

**Details**
- Contents: versions `in_review` in those campaigns, **excluding versions the user prepared** (NF-OP-02).
- Order: campaign review deadline (soonest first, none last), then overall result (FAIL, REVIEW, PASS), then time in review (oldest first).
- Each row: asset and version (`AS-101 v3`), campaign, channel, overall result, per-check bands, escalation flag, time in review.
- Filters: campaign, channel, overall result, escalated.

**Acceptance criteria**
- **AC-REVIEW-01.1** · integration — Given a user who is Maker and Checker in a campaign and prepared v3, when they open the queue, then v3 is not listed while other `in_review` versions are.
- **AC-REVIEW-01.2** · integration — Given three versions with different deadlines and results, when the queue loads, then they are ordered by deadline, then result, then age.

**Links:** UC-04 · Slice 3 · Data: review queue view · NF-OP-02 · Screen: SCR-04, SCR-12

## FR-REVIEW-02 Review screen

**Description:** One screen holds everything needed to decide.

**Details**
- Artwork with evidence regions highlighted; the three results with band, final score, model score and gates, reason, findings (rule code, quoted rule, verified flag, evidence text, page, region, uncertainty); N/A checks with their reason; submission record; claims; link to the comparison with the previous version (FR-ASSET-07); history.
- `manual_check` findings are listed as a checklist the Checker must tick before approving (FR-REVIEW-03).
- A sticky approval-readiness summary bar displays remaining Approve blockers (standing FAIL checks, unconfirmed N/A checks, unticked manual checks and open escalations) with jump links to each blocker (ADR-051).
- Model text, captions and claim text are rendered as text, never as HTML (Cybersecurity T10).
- Every action on the screen is reachable by keyboard; evidence regions have a text equivalent (NFR-A11Y-01, 02).

**Acceptance criteria**
- **AC-REVIEW-02.1** · e2e — Given a version with a FAIL on Check 01 and an N/A on Check 03, when the Checker opens it, then the screen shows the FAIL with its quote and highlighted region, and the N/A with its reason and a "Confirm N/A" action.
- **AC-REVIEW-02.2** · e2e — Given a caption containing `<script>`, when the review screen renders, then the text is shown literally and no script runs.
- **AC-REVIEW-02.3** · a11y — Given the review screen, when it is scanned by axe and operated by keyboard only, then there are no serious or critical violations and every decision can be made without a mouse.
- **AC-REVIEW-02.4** · e2e — Given a version in review with one unconfirmed N/A and two unticked manual checks, when the review screen opens, then the readiness bar lists both remaining blockers, Approve is disabled with the reason, and clearing them updates the bar and enables Approve.

**Links:** UC-04 · Slice 3 · Cybersecurity T10 · ADR-051 · Screen: SCR-13

## FR-REVIEW-03 Approve

**Description:** A Checker approves a version that has no standing FAIL.

**Details**
- Who: a Checker of the campaign who is **not the preparer** of the version.
- Guards: version `in_review`; for every check that is not N/A, the effective band (after overrides) is not FAIL; every N/A is confirmed (FR-REVIEW-07); every `manual_check` finding is ticked as checked by the Checker (ADR-040); the version is not escalated (FR-REVIEW-06).
- Creates an approval decision `APR-…` with the ticked checklist; the version becomes `approved`; campaign Admins are notified.
- Enforced in `packages/domain` and by a database trigger.

**Acceptance criteria**
- **AC-REVIEW-03.1** · db — Given a check with effective band FAIL, when approve is attempted through the API or by direct insert, then it is refused.
- **AC-REVIEW-03.2** · integration — Given an unconfirmed N/A or an unticked manual check, when approve is attempted, then it is refused with `VALIDATION_FAILED` naming what is missing.
- **AC-REVIEW-03.3** · integration — Given all guards pass, when the Checker approves, then the version is `approved`, an `APR-…` decision with the checklist exists and Admins get a notification.
- **AC-REVIEW-03.4** · integration — Given the preparer holds the Checker role, when they approve their own version, then it is refused with `SEPARATION_OF_DUTIES` and a `denied` history row records the reason (WF-01).

**Links:** UC-04, UC-12 · Slice 3 · Data: `decision` · ADR-030, 031, 040 · NF-OP-02 · Screen: SCR-13

## FR-REVIEW-04 Override one check

**Description:** A Checker who disagrees with a check's result changes its effective band, with a reason and evidence (NF-OP-06).

**Details**
- Allowed on a check whose band is FAIL or REVIEW, to a better band (PASS or REVIEW).
- Refused with `NOT_OVERRIDABLE` when any verified blocking or major finding of that check cites a rule with `overridable = false`.
- Requires a reason (≥ 20 characters) and one evidence file (PDF, PNG, JPG ≤ 10 MB).
- The AI result is never changed; the override is a decision with `from_band`, `to_band`, reason and evidence, shown beside the AI result. It counts in the override rate (FR-REVIEW-09).
- Any member of the campaign can download the evidence file (`GET /api/decisions/:decisionId/evidence`), so the Admin can check it before release (ADR-067).

**Acceptance criteria**
- **AC-REVIEW-04.1** · integration — Given Check 01 FAIL on an overridable rule, when the Checker overrides to PASS with a reason and evidence, then the effective band is PASS, the AI result is unchanged and both are shown (WF-02).
- **AC-REVIEW-04.2** · integration — Given a FAIL citing a rule with `overridable = false`, when an override is attempted, then it is refused with `NOT_OVERRIDABLE`.
- **AC-REVIEW-04.3** · integration — Given an override without evidence or with a 10-character reason, when it is submitted, then it is refused with `VALIDATION_FAILED`.
- **AC-REVIEW-04.4** · integration — Given an override with evidence, when a member of the campaign requests the evidence, then the stored file is returned as a download; when a user outside the campaign requests it, then it is refused.

**Links:** UC-04 · Slice 3 · Data: `decision` · ADR-030 · NF-OP-06 · Screen: SCR-13

## FR-REVIEW-05 Reject

**Description:** A Checker rejects a version with a comment that tells the Maker what to fix.

**Details**
- Who: a Checker who is not the preparer. Comment required (≥ 10 characters).
- The version becomes `rejected` (final). The preparer is notified in the app and by email. The Maker answers with a new version (FR-ASSET-01).

**Acceptance criteria**
- **AC-REVIEW-05.1** · e2e — Given v2 in review, when the Checker rejects it with a comment, then v2 is `rejected`, the Maker sees the comment and can upload v3, and v2 stays readable (rejection loop, NF-OP-01).
- **AC-REVIEW-05.2** · integration — Given an empty comment, when reject is submitted, then it is refused with `VALIDATION_FAILED`.

**Links:** UC-05 · Slice 3 · ADR-030 · NF-OP-01 · Screen: SCR-13

## FR-REVIEW-06 Escalate and resolve an escalation

**Description:** A Checker who needs another opinion on scope or evidence escalates to the campaign Admins.

**Details**
- Escalate: comment required; the version stays `in_review` with the escalation flag; Admins are notified in the app and by email; the version appears in their escalation list.
- Resolve: a campaign Admin who is not the preparer answers with a comment; the flag is cleared and the escalating Checker is notified.
- While escalated, Approve is refused; Reject is allowed.

**Acceptance criteria**
- **AC-REVIEW-06.1** · integration — Given a version in review, when the Checker escalates with a comment, then it stays `in_review`, is flagged, and appears in the Admins' escalation list with a notification.
- **AC-REVIEW-06.2** · integration — Given an escalated version, when the Checker tries to approve, then it is refused; after an Admin resolves it with a comment, approve is possible.

**Links:** UC-06 · Slice 3 · ADR-030 · Screen: SCR-13, SCR-14

## FR-REVIEW-07 Confirm N/A

**Description:** A Checker confirms each check the system marked N/A.

**Details**
- Who: a Checker who is not the preparer. Optional comment.
- A Checker who thinks the check should apply rejects the version and says so; the Maker fixes channel or intent in a new version.

**Acceptance criteria**
- **AC-REVIEW-07.1** · integration — Given Check 03 N/A, when the Checker confirms it, then a `confirm_na` decision exists for that check and it no longer blocks approval.

**Links:** UC-04 · Slice 3 · ADR-029 · Screen: SCR-13

## FR-REVIEW-08 Decisions are safe to repeat and never stale

**Description:** A decision applies only to the version state the Checker saw, and only once.

**Details**
- Every decision request carries the version id, the status the screen loaded and an idempotency key.
- If the version changed since the screen loaded, the API answers `STALE_VERSION` (409) and the screen reloads.
- A repeated request with the same key has no second effect and returns the first outcome (WF-06).

**Acceptance criteria**
- **AC-REVIEW-08.1** · integration — Given the same approve request sent twice with one key, when both arrive, then one decision exists and both responses are identical (WF-06).
- **AC-REVIEW-08.2** · integration — Given the screen loaded while the version was `in_review` and another Checker rejected it since, when approve is sent, then the API answers `STALE_VERSION`.

**Links:** UC-04 · Slice 3 · NF-OP-09 · Screen: SCR-13

## FR-REVIEW-09 Override-rate view

**Description:** Admins and org admins see where people disagree with the model.

**Details**
- Override rate = overrides ÷ scored checks that received a decision, by check, by prompt version and by pack version, for a chosen period and campaign.
- Lists the most overridden rules with counts and links to the decisions.

**Acceptance criteria**
- **AC-REVIEW-09.1** · integration — Given 10 reviewed Check 01 results with 3 overrides on prompt version p2, when the view loads, then Check 01 / p2 shows 30%.
- **AC-REVIEW-09.2** · integration — Given a Maker or Checker without an Admin role, when they request the view, then the API answers `FORBIDDEN`.

**Links:** UC-16 · Slice 7 · PRD §8 · Screen: SCR-23

## FR-REVIEW-10 Keyboard shortcuts and finding-to-artwork navigation

**Description:** Reviewers navigate findings, artwork pages and zoom levels from the keyboard, with bidirectional highlighting between findings and artwork regions (ADR-050).

**Details**
- Selecting a finding card highlights its evidence box on the artwork, switches to its page and scrolls it into view; clicking a highlighted region focuses its finding card.
- Keyboard shortcuts work when focus is outside text inputs: `J`/`K` next/previous finding, `[`/`]` previous/next artwork page, `+`/`-`/`0` zoom in/out/reset, `?` opens the shortcut reference dialog.
- Shortcuts never trigger destructive or irreversible decisions directly.
- Single-key shortcuts can be **turned off** with a switch in the `?` dialog; the choice is remembered in the browser. This meets WCAG 2.1.4 (Character Key Shortcuts), so speech-input users do not trigger them by accident.

**Acceptance criteria**
- **AC-REVIEW-10.1** · e2e — Given a multi-page version with findings on page 1 and page 2, when the Checker selects the page-2 finding by mouse or with `J`, then the artwork switches to page 2, highlights the matching region and scrolls it into view.
- **AC-REVIEW-10.2** · a11y — Given the review screen, when the user presses `?` outside a text input, then a keyboard-accessible shortcut dialog opens, traps focus and closes on Escape returning focus to the trigger.
- **AC-REVIEW-10.3** · e2e — Given the shortcut switch in the `?` dialog is turned off, when the user presses `J`, `]` or `+` on the review screen and then reloads the page, then nothing happens on either press and the switch is still off (WCAG 2.1.4).

**Links:** UC-04 · Slice 3 · ADR-050 · NFR-A11Y-02 · Screen: SCR-13
