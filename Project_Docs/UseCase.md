# Use cases — Brand Compliance AI

**Status:** v0.1 (Stage 3 draft, 2026-12-07) · **Owner:** KEM (PO/PM)
End-to-end scenarios, written as the source for E2E tests. Acceptance criteria live only in `Modules/*.md`; this file links to them. Seed data: the demo campaign "Nera Q1 Launch" (packs mapped, allowed marks with one expired), users Mai (Maker), Chi (Checker), An (Admin, campaign owner), Dung (Maker **and** Checker), Olivia (org admin). Names are fictional.

| UC | Title | Main actors | E2E test |
|---|---|---|---|
| UC-01 | Prepare and submit a version | Maker | `e2e/uc01-prepare-submit.spec.ts` |
| UC-02 | Scoring completes and results are explained | System, Maker, Checker | `e2e/uc02-scoring-results.spec.ts` |
| UC-03 | Scoring fails, then Retry | System, Maker | `e2e/uc03-scoring-retry.spec.ts` |
| UC-04 | Checker overrides a check and approves | Checker | `e2e/uc04-override-approve.spec.ts` |
| UC-05 | Rejection loop with comparison | Checker, Maker | `e2e/uc05-rejection-loop.spec.ts` |
| UC-06 | Escalation | Checker, Admin | `e2e/uc06-escalation.spec.ts` |
| UC-07 | Release with manifest, export and notification | Admin | `e2e/uc07-release.spec.ts` |
| UC-08 | Release blocked by a gate | Admin | `e2e/uc08-release-blocked.spec.ts` |
| UC-09 | Admin rejects an approved version | Admin, Maker | `e2e/uc09-admin-reject.spec.ts` |
| UC-10 | Rule administration: guideline to published pack | Org admin, Admin | `e2e/uc10-rule-pack.spec.ts` |
| UC-11 | Campaign and team setup | Org admin, Admin, invitee | `e2e/uc11-campaign-team.spec.ts` |
| UC-12 | Self-approval and role bypass are refused | Maker-Checker, any user | `e2e/uc12-separation.spec.ts` |
| UC-13 | Read the history of a version | Any member, Admin | `e2e/uc13-history.spec.ts` |
| UC-14 | Daily AI quota reached | System, Maker, org admin | `e2e/uc14-quota.spec.ts` |
| UC-15 | Revoke a rule pack | Org admin, Admin | `e2e/uc15-revoke-pack.spec.ts` |
| UC-16 | Review the override rate | Admin | `e2e/uc16-override-rate.spec.ts` |

---

## UC-01 Prepare and submit a version

- **Preconditions:** Mai is Maker in an active campaign with packs mapped.
- **Main flow:** Mai creates asset "Standee Orchard Road" → uploads `(Standee) banners.pdf` after reading the data notice → the browser hashes the file, the system stores v1 in `draft` → Mai sets channel `event`, intent `product_offer`, caption, and adds claim "Zero FX fees" with its source and limits → Mai submits → the screen shows v1 `scoring` at once.
- **Alternatives:** wrong type, too large or too many pages → refused with a clear message (AC-ASSET-01.2). Hash mismatch → refused (AC-ASSET-01.3). Missing intent → Submit refused (AC-ASSET-04.2). Upload by mistake → Mai discards the draft (FR-ASSET-05). An earlier version still in review → "New version" is hidden and the API refuses (AC-ASSET-01.4).
- **Postconditions:** v1 `scoring`, three runs created, submission record frozen, history rows written.
- **FRs:** FR-CAMP-06, FR-ASSET-01 … 05, FR-SCORE-01.

## UC-02 Scoring completes and results are explained

- **Preconditions:** a version in `scoring` (UC-01).
- **Main flow:** the consumer uploads the file once to the provider → three checks run in parallel → outputs are validated, quotes verified, gates applied → results stored → the version moves to `in_review` → the provider file is deleted → Mai and the Checkers are notified → the version page shows per-check band, final and model score, gates, reason, findings with rule code and quote, highlighted evidence.
- **Alternatives:** Check 03 N/A for a brand-identity asset with no claims (AC-SCORE-01.2). A suspected injection caps the check at REVIEW and is flagged (FR-SCORE-14). A near-threshold logo becomes a manual check (AC-SCORE-05.4).
- **Postconditions:** results immutable; overall result = lowest non-N/A band.
- **FRs:** FR-SCORE-01 … 07, 12 … 14, FR-NOTIF-01.

## UC-03 Scoring fails, then Retry

- **Preconditions:** a version in `scoring`; the provider is made to fail (fault fixture).
- **Main flow:** Check 02 times out three times → its run fails, Checks 01 and 03 succeed → the version is `scoring_failed` with "AI service did not answer" → Mai and the Admins are notified → after the provider recovers, Mai presses Retry → only Check 02 runs again in round 2 → the version reaches `in_review`.
- **Alternatives:** the run hangs → the watchdog fails the version at 10 minutes (AC-SCORE-09.1). A newer version exists → Retry refused (AC-SCORE-10.2). Safety block → "AI could not assess", not retried (AC-SCORE-08.4).
- **Postconditions:** the failed round stays in history beside the new one (WF-05).
- **FRs:** FR-SCORE-08 … 10, FR-HIST-01.

## UC-04 Checker overrides a check and approves

- **Preconditions:** v1 `in_review` with Check 01 FAIL on an illustration the AI took for a partner mark; Check 03 PASS; one manual check (logo near minimum size).
- **Main flow:** Chi opens the queue → opens v1 → reads the FAIL's quote and region → overrides Check 01 to PASS with a reason and the designer's source file as evidence → measures the logo and ticks the manual check → approves → v1 `approved` with `APR-…` → An is notified.
- **Alternatives:** the rule is not overridable → refused (AC-REVIEW-04.2). An N/A not confirmed or a manual check not ticked → Approve refused (AC-REVIEW-03.2). Another Checker acted first → `STALE_VERSION`, screen reloads (AC-REVIEW-08.2). Double click → one decision (WF-06).
- **Postconditions:** the AI result and the override are both visible; the override counts in the override rate.
- **FRs:** FR-REVIEW-01 … 04, 07, 08, FR-SCORE-06.

## UC-05 Rejection loop with comparison

- **Preconditions:** v2 `in_review` with "0% interest, one rate all year" contradicted by small print.
- **Main flow:** Chi rejects v2 with "Headline contradicts the 24% p.a. condition; put the condition next to the claim" → Mai is notified in the app and by email → Mai uploads v3 with the fixed artwork and caption, submits → Chi opens v3 and its comparison with v2: artwork side by side, caption change and removed claim listed → Chi approves v3.
- **Postconditions:** v2 stays `rejected` and readable; v3 `approved` (NF-OP-01).
- **FRs:** FR-REVIEW-05, FR-ASSET-07, 08, FR-NOTIF-01, 02.

## UC-06 Escalation

- **Preconditions:** v4 `in_review`; Chi is unsure whether a sponsor mark needs permission.
- **Main flow:** Chi escalates with a comment → v4 stays `in_review`, flagged → An is notified and sees it in the escalation list → An resolves with "Permission ref P-77 covers social until June" → Chi is notified → Chi approves.
- **Alternatives:** Chi tries to approve before resolution → refused (AC-REVIEW-06.2). Chi rejects instead → allowed.
- **FRs:** FR-REVIEW-06, FR-NOTIF-01, 02.

## UC-07 Release with manifest, export and notification

- **Preconditions:** v3 `approved` by Chi, prepared by Mai; An is Admin and neither.
- **Main flow:** An opens the release list → v3 shows every gate passing → An releases → `REL-…` with manifest → v3 `released` and locked → export (file, manifest JSON, HTML summary) created → An as owner gets the in-app notification and email; Mai is notified in the app.
- **Alternatives:** email fails → release stands, status `failed` (AC-NOTIF-02.1). Two Admins click at once → one release (AC-REL-02.2).
- **Postconditions:** the released file's hash equals the manifest's hash.
- **FRs:** FR-REL-01, 02, 04 … 06, FR-NOTIF-01, 02.

## UC-08 Release blocked by a gate

- **Main flow A (WF-03, ADR-043):** v2 approved; Mai spots a wrong date and uploads v3 → v2 is labelled Superseded and An is notified → An tries to release v2 anyway → blocked on gate 2 with the message "v3 exists; only the latest version can be released" → the blocked attempt is in history. If Mai discards v3 instead of submitting it, v2 is the latest again and can be released.
- **Main flow B (WF-04):** v5 approved; the campaign's end date passes → An tries to release → blocked on gate 4; the approval is kept.
- **Main flow C:** Dung approved v6 and also holds Admin → Dung tries to release → blocked on gate 7 (`SEPARATION_OF_DUTIES`).
- **Other gates:** checksum mismatch (gate 3), revoked pack (gate 5, UC-15), expired allowed mark (gate 6).
- **FRs:** FR-REL-02, 03, FR-ROLE-04, FR-HIST-01.

## UC-09 Admin rejects an approved version

- **Main flow:** v7 `approved` → An notices a wrong store address → rejects with the reason → v7 `rejected` → Mai is notified and uploads v8.
- **Alternatives:** no reason → refused; the preparer holding Admin tries → `SEPARATION_OF_DUTIES`.
- **FRs:** FR-REL-07 (ADR-038).

## UC-10 Rule administration: guideline to published pack

- **Main flow:** Olivia uploads NF-BG v1.0 → the browser extracts page text and the template parser proposes 68 rules (no model call) → Olivia reviews each beside its page, sets check type, applies-to, channels, intents, severity, overridable, needs-manual (NF-LG-03, NF-LG-04, NF-VI-03 manual; NF-OP rules process) → approves → publishes `NF-PACK-SG-DIGITAL@1.0.1` with the FSG-03 asset passages → An maps it to `social` in the campaign → later versions use it.
- **Alternatives:** a guideline without a known template → model extraction job; mismatches flagged (FR-RULE-03). Adding a draft rule to a pack → refused.
- **Also in this use case:** An adds an allowed mark with channels, validity and permission reference (FR-CAMP-04).
- **FRs:** FR-RULE-01 … 05, FR-CAMP-03, 04.

## UC-11 Campaign and team setup

- **Main flow:** Olivia signs in → creates campaign "Nera Q1 Launch" with owner An, end date and review deadline → An invites Dung as Maker and Checker → the link is shown to An to copy and is emailed → Dung opens it, sets a display name and password → Dung signs in and sees the campaign → An locks the campaign to pause it; uploads, submissions and releases stop, reviews continue (`SRS.md` P-17).
- **Alternatives:** expired or used invitation → refused (AC-AUTH-03.2). Five wrong passwords → rate limited (AC-AUTH-01.2). Removing the last Admin → refused. Forgotten password → Olivia issues a reset link (FR-AUTH-04).
- **FRs:** FR-AUTH-01 … 04, FR-ROLE-01, 02, FR-CAMP-01, 02, 05.

## UC-12 Self-approval and role bypass are refused

- **Main flow (WF-01):** Dung prepares v1 and submits → v1 does not appear in Dung's review queue → Dung opens v1 by URL and tries Approve → refused with "You prepared this version" → the history shows a `denied` row with the reason.
- **Also:** a Maker calls the approve endpoint directly → `FORBIDDEN`; a non-member opens a version id → `NOT_FOUND`; a direct SQL insert of a self-approval is refused by the trigger.
- **FRs:** FR-ROLE-03, 04, FR-REVIEW-01, 03, FR-HIST-01.

## UC-13 Read the history of a version

- **Main flow:** An opens v3's history → sees upload, record edits, submit, run rounds with model and prompt versions, results with scores and reasons, override with evidence, approval `APR-…`, release `REL-…` with the hash, all in Singapore time → filters the campaign activity to `denied` and finds Dung's attempt.
- **Alternatives:** Mai opens the same history → denied attempts are hidden from Mai.
- **FRs:** FR-HIST-01 … 03.

## UC-14 Daily AI quota reached

- **Main flow:** the day's calls reach the cap → Mai submits → runs fail with "daily AI quota reached" without calling the provider → the version is `scoring_failed` → Olivia sees the cap reached on the AI usage page → the next day Mai presses Retry and scoring completes.
- **Alternatives:** the provider is down for long → an org admin switches `LLM_PROVIDER` or `LLM_MODEL` in configuration and Mai retries (ADR-022).
- **FRs:** FR-SCORE-10, 11, FR-OPS-03.

## UC-15 Revoke a rule pack

- **Main flow:** Olivia finds a wrong rule in `NF-PACK-SG-PRINT@1.0.0` → revokes it with a reason → An's approved standee v2, scored with it, is blocked on gate 5 when released → An maps the corrected `@1.0.1` → Mai uploads v3 (same file) and submits → v3 is scored with the new pack → after approval, v3 is released.
- **FRs:** FR-RULE-06, FR-CAMP-03, FR-REL-02, 03.

## UC-16 Review the override rate

- **Main flow:** An opens the override-rate view for the last month → Check 01 shows 30% on prompt version p2, mostly on NF-LG-09 → An opens the listed decisions and reports the pattern to the team that owns the prompts.
- **FRs:** FR-REVIEW-09.
