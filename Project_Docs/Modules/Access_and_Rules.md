# Module 6 — Team, roles and rule administration

**Codes:** FR-AUTH-01 … 04 · FR-ROLE-01 … 04 · FR-RULE-01 … 06 · **Status:** v0.2 (Stage 4, 2026-12-07) · **Source:** PRD §4, §6 Module 6 · `AI-ML.md` §3 · ADR-016, 019, 028, 031, 036, 037, 042
Related: `SRS.md` §2 (role matrix), `Cybersecurity.md` T1, T2, T7, T11, T12, `Data.md` §3.1–3.2.

---

## Sign-in and invitations

### FR-AUTH-01 Sign in and sign out

**Description:** Users sign in with email and password; there is no open sign-up (ADR-037).

**Details**
- Better Auth in our database; session in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; sessions expire after 7 days or on sign-out.
- Wrong email or password gives one generic message. After 5 failed attempts for one email in 15 minutes, further attempts are refused with `RATE_LIMITED` for 15 minutes.
- Seeded demo accounts exist for each role, including one person holding Maker and Checker in the same campaign (QA §3).

**Acceptance criteria**
- **AC-AUTH-01.1** · integration — Given a valid account, when the user signs in, then a session cookie with `HttpOnly`, `Secure` and `SameSite=Lax` is set, and sign-out ends the session.
- **AC-AUTH-01.2** · integration — Given 5 failed attempts in 15 minutes, when a sixth attempt is made with the right password, then it is refused with `RATE_LIMITED`.
- **AC-AUTH-01.3** · integration — Given the sign-up endpoint, when it is called without an invitation, then it is refused.

**Links:** UC-11 · Slice 1 · ADR-016, 037 · Cybersecurity T10, T11 · Screen: SCR-01

### FR-AUTH-02 Invite a member

**Description:** A campaign Admin or an org admin invites a person by email with one or more roles in a campaign.

**Details**
- Input: email, campaign, roles (`maker`, `checker`, `admin`; at least one). Campaign Admins invite only into their campaigns; org admins into any.
- The invitation token is single-use, stored as a hash, and expires after 7 days.
- The invitation link is **shown to the inviter to copy** and also emailed through Resend (ADR-042). A failed email is shown as such; the invitation stays valid.
- Inviting an existing user adds the roles when they accept.

**Acceptance criteria**
- **AC-AUTH-02.1** · integration — Given an Admin of campaign A, when they invite someone into campaign B, then it is refused with `FORBIDDEN`.
- **AC-AUTH-02.2** · integration — Given the email provider refuses the message, when the invitation is created, then it still exists, the inviter sees the copyable link, and the email status is `failed`.

**Links:** UC-11 · Slice 6 · Data: `invitation` · Cybersecurity T12 · Screen: SCR-02, SCR-06

### FR-AUTH-03 Accept an invitation

**Description:** The invitee opens the link, sets a display name and a password, and joins the campaign with the invited roles.

**Details**
- Password: 12–128 characters; refused if it equals the email or is on a short list of common passwords.
- Expired, used or revoked links are refused with a clear message and no account change (NF-OP-02 test case).
- Acceptance writes the roles and a history row.
- When the invited email already has an account, the page asks the invitee to sign in with their current password and then shows only **Join campaign**; no name or password is asked. Accepting for an existing account needs a session of that same email, and a new password sent with it is refused with `VALIDATION_FAILED`, so the account password never changes silently (ADR-067).

**Acceptance criteria**
- **AC-AUTH-03.1** · integration — Given a valid invitation for Maker and Checker, when the invitee accepts with a valid password, then the account exists and holds both roles in that campaign.
- **AC-AUTH-03.2** · integration — Given an invitation already used or older than 7 days, when it is opened, then it is refused and no roles change.
- **AC-AUTH-03.3** · integration — Given an invitation for an email that already has an account, when it is read, then it says the account exists; when it is accepted with a new password or without a session of that email, then it is refused and the password and roles are unchanged; when that user, signed in, accepts it, then they hold the invited roles.

**Links:** UC-11 · Slice 6 · Cybersecurity T12 · Screen: SCR-02

### FR-AUTH-04 Reset a password

**Description:** A user who forgot their password gets a reset link from an org admin.

**Details**
- An org admin issues a single-use reset link valid for 24 hours, shown to copy and sent by email. The user sets a new password under the same policy; all their sessions end.
- No self-service reset by email in the demo (keeps email volume and abuse surface low).

**Acceptance criteria**
- **AC-AUTH-04.1** · integration — Given a reset link, when the user sets a new password, then the old password stops working, existing sessions end, and the link cannot be used again.

**Links:** UC-11 · Slice 6 · `SRS.md` P-04 (ADR-044) · Screen: SCR-03, SCR-25

## Roles and authorization

### FR-ROLE-01 Roles per campaign, several per person

**Description:** Roles are held per campaign; one person may hold several (ADR-031).

**Details**
- Campaign roles: `maker`, `checker`, `admin`. Platform role: `org_admin` (creates campaigns, manages guidelines and packs, manages members of any campaign; does not decide or release unless also given that campaign role).
- The permission matrix in `SRS.md` §2 is defined once in `packages/domain` and used by the API and the UI.

**Acceptance criteria**
- **AC-ROLE-01.1** · unit — Given the permission matrix, when each role is checked against each action, then the result equals the table in `SRS.md` §2.

**Links:** UC-11 · Slice 6 · ADR-031 · Screen: SCR-06

### FR-ROLE-02 Change or remove roles

**Description:** A campaign Admin or an org admin changes a member's roles.

**Details**
- Add or remove any campaign role; removing the last Admin of a campaign is refused.
- Removing a role does not change past decisions; it applies to the next request.
- Every change is recorded with actor, member, old and new roles.

**Acceptance criteria**
- **AC-ROLE-02.1** · integration — Given a campaign with one Admin, when that role is removed, then it is refused with `VALIDATION_FAILED`.
- **AC-ROLE-02.2** · integration — Given a Checker whose role is removed, when they next call approve, then it is refused with `FORBIDDEN` and their past decisions are unchanged.

**Links:** UC-11 · Slice 6 · Screen: SCR-06

### FR-ROLE-03 Authorization on every request

**Description:** The server decides every permission; hiding a button is never the control.

**Details**
- One authorization layer on every API route reads roles from `campaign_member` and `org_role`, never from the client.
- A user who is not a member of the campaign gets `NOT_FOUND`; a member without the role gets `FORBIDDEN`. An org admin can read every campaign without being a member and may use the campaign-management actions of `SRS.md` §2.2, but gets `FORBIDDEN` on decisions and releases unless also given that campaign role.
- The UI shows only permitted actions, using the same matrix.

**Acceptance criteria**
- **AC-ROLE-03.1** · integration — Given every role and a non-member, when every endpoint is called directly, then only the actions allowed by the matrix succeed (0 forbidden actions succeed).

**Links:** UC-12 · Slice 3 · Cybersecurity T1 · Screen: SCR-26

### FR-ROLE-04 Separation of duties on each version

**Description:** Whatever roles a person holds, the preparer of a version cannot decide on it or release it, and the approving Checker cannot release it (NF-OP-02).

**Details**
- Applies to approve, reject, override, escalate, confirm N/A, Admin reject, resolve escalation and release.
- Enforced in `packages/domain` and by database triggers.
- A refused attempt answers `SEPARATION_OF_DUTIES` and writes a history row with outcome `denied` and the reason.

**Acceptance criteria**
- **AC-ROLE-04.1** · db — Given a decision row whose actor is the version's preparer, when it is inserted directly in SQL, then the trigger refuses it.
- **AC-ROLE-04.2** · e2e — Given a person who is Maker and Checker, when they try to approve their own version, then the screen shows the refusal and the version history shows the denied attempt (WF-01).

**Links:** UC-12 · Slice 3 · ADR-031 · Cybersecurity T2 · Screen: SCR-13, SCR-15

## Guidelines, rules and rule packs

### FR-RULE-01 Upload a guideline

**Description:** An org admin uploads a guideline document as the source of rules.

**Details**
- PDF ≤ 50 MB and ≤ 200 pages; kind `brand` or `regulation`; code (for example `NF-BG`), version label, language.
- The browser extracts the page text with pdf.js and sends it with the file (no parsing on the server).
- Seeds provide NF-BG v1.0 and MAS FSG-03 at first start.

**Acceptance criteria**
- **AC-RULE-01.1** · integration — Given an org admin, when they upload NF-BG v1.0, then a guideline row exists with its hash and status `pending`, and the page texts are stored with it.

**Links:** UC-10 · Slice 6 · Data: `guideline` · Screen: SCR-20

### FR-RULE-02 Extract rules with a template parser

**Description:** When the guideline uses a known page template, rules are extracted in the browser without a model call (ADR-036).

**Details**
- Known template for NF-BG: code line `NF-XX-NN / CHAPTER` → title → *Quy chuẩn* (standard) → *Cách kiểm* (how to check) → *Ca kiểm thử* or *Ghi kết quả* (test case). Each rule keeps its page number.
- Output: one draft rule per page with code, title, page, standard text, how to check, test case; the org admin then classifies and approves (FR-RULE-04).
- Spike S4 step A: 68 of 68 NF-BG rules extracted with every section.

**Acceptance criteria**
- **AC-RULE-02.1** · unit — Given the NF-BG v1.0 page texts, when the parser runs, then it returns 68 rules with distinct codes, each with standard text, how to check and test case, and NF-LG-09 on page 13.

**Links:** UC-10 · Slice 6 · ADR-036 · AI-ML §3.3 · Screen: SCR-20

### FR-RULE-03 Extract rules with the model

**Description:** A guideline without a known template is read by the model in page ranges, then checked against its own text.

**Details**
- Runs as a background job (same queue, lease and retry pattern as scoring).
- The model returns candidate rules; each `standard_text` must match the page text after normalisation; mismatches are flagged, not dropped.
- Counts against the daily AI cap.

**Acceptance criteria**
- **AC-RULE-03.1** · integration — Given a guideline without a known template, when extraction finishes, then draft rules exist with page numbers, and any whose standard text does not match the page text is flagged.

**Links:** UC-10 · Slice 6 · ADR-019 · AI-ML §3.3 · Screen: SCR-20

### FR-RULE-04 Review and approve rules

**Description:** The org admin is the gate: only approved rules can enter a pack.

**Details**
- Review screen: the PDF page beside each draft rule. The PDF is read from the file store (`GET /api/admin/guidelines/:guidelineId/file`, org admin only), so it opens on any device, not only in the uploader's browser (ADR-067).
- The org admin may correct a draft rule's text (the correction is recorded) and sets check type (`logo`, `brand`, `mas`), applies to (`asset`, `process`), channels, intents, severity (`blocking`, `major`, `minor`), `overridable`, `needs_manual`.
- Pixel-precise rules (NF-LG-03, NF-LG-04, NF-LG-11, NF-VI-01, NF-VI-03) are set `needs_manual` (ADR-040); on social and web the browser measures them (ADR-071). Process rules (NF-OP, most of FSG-03) are `process` and never scored.
- Approval freezes the standard text. Retiring a rule removes it from future packs only.

**Acceptance criteria**
- **AC-RULE-04.1** · db — Given an approved rule, when its standard text is updated, then the database refuses it.
- **AC-RULE-04.2** · integration — Given a draft rule, when it is added to a pack, then it is refused; once approved, it can be added.
- **AC-RULE-04.3** · integration — Given a stored guideline, when an org admin requests its file, then the stored PDF is returned; when a user who is not an org admin requests it, then it is refused with `FORBIDDEN`.

**Links:** UC-10 · Slice 6 · Data: `rule` · ADR-019, 040 · Cybersecurity T7 · Screen: SCR-21

### FR-RULE-05 Publish a rule pack

**Description:** The org admin assembles approved asset rules and MAS passages into a versioned, immutable pack (ADR-028).

**Details**
- Pack: code, semantic version, market, channels, valid from/until, rules, QA cases reference. Publishing writes a manifest (list of rule codes and text hashes) and freezes the pack.
- A change means a new version (for example 1.0.0 → 1.1.0) and a golden-set re-run before campaigns switch to it.
- Seeds: `NF-PACK-SG-DIGITAL@1.0.0` (social, web, email) and `NF-PACK-SG-PRINT@1.0.0` (print, event), both with the FSG-03 asset passages (ADR-039).

**Acceptance criteria**
- **AC-RULE-05.1** · db — Given a published pack, when a rule is added to or removed from it, then the database refuses it.
- **AC-RULE-05.2** · integration — Given approved rules, when the org admin publishes `NF-PACK-SG-DIGITAL@1.0.1`, then the pack and its manifest are stored and it can be mapped to campaigns.
- **AC-RULE-05.3** · unit — Given one guideline whose rules cannot be read, when the org admin opens Rule packs, then the screen names it, a new pack can be made from the other guidelines, and only a pack that holds rules of that guideline cannot be copied.

**Links:** UC-10 · Slice 6 · Data: `rule_pack`, `pack_rule` · ADR-028, 039 · Screen: SCR-22

### FR-RULE-06 Revoke a rule pack

**Description:** The org admin revokes a pack that must no longer be relied on.

**Details**
- Reason required. A revoked pack cannot be mapped; campaigns that map it refuse new submissions on that channel until remapped; approved versions scored with it cannot be released (gate 5).

**Acceptance criteria**
- **AC-RULE-06.1** · integration — Given an approved version scored with a pack that is then revoked, when release is attempted, then it is blocked on gate 5.

**Links:** UC-15 · Slice 6 · ADR-028, 032 · Screen: SCR-22
