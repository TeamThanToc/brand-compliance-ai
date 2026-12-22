# Cross-cutting — History, notifications and operations

**Codes:** FR-HIST-01 … 03 · FR-NOTIF-01 … 02 · FR-OPS-01 … 03 · **Status:** v0.2 (Stage 4, 2026-12-07) · **Source:** PRD §6 Module 4, §7 · `Architecture.md` §10 · `DevOps-SRE.md` §5 · ADR-011, 021, 041, 042, 053
Related: `Data.md` §3.5–3.6 and §6, `Cybersecurity.md` T3.

---

## History

### FR-HIST-01 Record every action

**Description:** Every action that changes state, and every refused attempt at a guarded action, writes one append-only history row in the same transaction.

**Details**
- Actions recorded: invitation created and accepted; role granted and removed; campaign created and changed; pack mapped; mark added and changed; asset created; version uploaded, record and claims edited, submitted, discarded; run created, succeeded, failed; scoring failed; retry; each decision (approve, reject, override, escalate, confirm N/A, Admin reject); escalation resolved; release; blocked release; export; guideline uploaded; rules extracted, corrected, approved, retired; pack published and revoked.
- Each row: time, actor and the roles they held, action, outcome (`ok`, `denied`, `blocked`), reason, campaign, asset, version, file hash, run, pack, decision, release, request id, details.
- Rows about a version always carry its id (NF-OP-10). The app role can only insert and read.

**Acceptance criteria**
- **AC-HIST-01.1** · integration — Given each action above, when it succeeds, then exactly one history row with the right action and ids is written in the same transaction, and none is written if the action fails.
- **AC-HIST-01.2** · db — Given the app role, when it updates or deletes a history row, then the database refuses it.
- **AC-HIST-01.3** · integration — Given every history row produced by the demo script, when they are checked, then none about a version lacks `version_id`.

**Links:** UC-13 · Slice 5 · Data: `audit_event` · Cybersecurity T3 · NF-OP-10 · Screen: SCR-17, SCR-18

### FR-HIST-02 Version history view

**Description:** A readable, complete timeline for one version: who did what, when, on which file, against which rules.

**Details**
- Chronological rows with readable ids (`AS-101 v3`, `RUN-…`, `APR-…`, `REL-…`), actor, action, outcome, file hash, pack version, model and prompt version, score and reason where relevant.
- Visible to campaign members; denied and blocked attempts are visible to Admins and org admins.
- Times shown in Singapore time with the zone stated.
- Includes a browser print-ready audit summary (`@media print` / "Print audit summary" action) showing readable ids, SHA-256 hash, pack/model/prompt versions, scores, decisions and SGT timestamps, respecting the role visibility filter (ADR-053).

**Acceptance criteria**
- **AC-HIST-02.1** · e2e — Given a version that went through upload, submit, a failed round, Retry, override, approval and release, when its history opens, then every step appears in order with actor, time and the ids above.
- **AC-HIST-02.2** · integration — Given a Maker, when they open a history containing a denied attempt, then the denied row is not shown to them; an Admin sees it.
- **AC-HIST-02.3** · e2e — Given a version history page open as an Admin and as a Maker, when print view is rendered, then all timeline metadata and SGT timestamps are formatted cleanly for print and denied rows appear only for the Admin.

**Links:** UC-13 · Slice 5 · Data: version history view · ADR-053 · Screen: SCR-17

### FR-HIST-03 Campaign activity

**Description:** Admins and org admins search the history of a whole campaign.

**Details**
- Filters: actor, action, outcome, asset, date range. Paged, newest first.

**Acceptance criteria**
- **AC-HIST-03.1** · integration — Given a campaign with denied and blocked attempts, when an Admin filters by outcome `denied`, then only denied rows are listed, newest first.

**Links:** UC-13 · Slice 5 · Screen: SCR-18

## Notifications

### FR-NOTIF-01 In-app notifications

**Description:** People are told when something needs them or concerns their work.

**Details**

| Event | Recipients |
|---|---|
| Version scored (`in_review`) | Preparer; campaign Checkers |
| Scoring failed | Preparer; campaign Admins |
| Rejected (by Checker or Admin) | Preparer |
| Escalated | Campaign Admins |
| Escalation resolved | Escalating Checker |
| Approved | Campaign Admins |
| Approved version superseded by a new upload (ADR-043) | Campaign Admins |
| Released | Campaign owner; preparer |

- A bell shows the unread count; opening a notification marks it read and links to the version.
- The actor is never notified of their own action.

**Acceptance criteria**
- **AC-NOTIF-01.1** · integration — Given each event in the table, when it happens, then exactly the listed recipients (minus the actor) get one notification.
- **AC-NOTIF-01.2** · e2e — Given an unread notification, when the user opens it, then the count drops by one and the version opens.

**Links:** UC-05, UC-06, UC-07 · Slice 7 · ADR-011 · Screen: SCR-04, SCR-19

### FR-NOTIF-02 Email for key events

**Description:** Invitations, password-reset links, rejections, escalations and releases are also emailed through Resend (ADR-042, `SRS.md` P-14).

**Details**
- Sent after the transaction commits; one retry after a minute; the status (`sent`, `failed`) is stored. A failed email never blocks or undoes the action, and the in-app notification always exists.
- When email is not configured (no Resend key or sender), a notification's email status is `none` and the screen shows no email line, because nothing was attempted (ADR-066). Invitation and reset links keep `failed` with "share the link yourself", since that person still needs the link.
- Emails contain the action, ids and a link to the app; no artwork and no claim text.
- Stays within the provider's free limits; above a daily threshold, email stops and the in-app notification remains.

**Acceptance criteria**
- **AC-NOTIF-02.1** · integration — Given a release, when the email provider fails twice, then the release stands, the owner has the in-app notification, and the email status is `failed`.
- **AC-NOTIF-02.2** · unit — Given a rejection email, when it is built, then it contains the version id, the comment and a link, and no artwork or claim text.
- **AC-NOTIF-02.3** · unit — Given email is not configured, when a rejection notification is processed, then the in-app notification exists and its email status is `none`, not `failed`.

**Links:** UC-07 · Slice 7 · ADR-011, 042, 066 · Screen: SCR-19

## Operations

### FR-OPS-01 Health endpoints

**Description:** A liveness check for uptime monitoring that never wakes the database, and a deep check for people.

**Details**
- `GET /api/health`: app version and time; no database, R2 or provider access (ADR-035).
- `GET /api/health/deep`: org admins only; checks database, R2 and provider with timings; used by hand to warm up before a demo.

**Acceptance criteria**
- **AC-OPS-01.1** · integration — Given the health endpoint, when it is called, then it answers without any database query.
- **AC-OPS-01.2** · integration — Given a non-admin, when they call the deep check, then it is refused with `FORBIDDEN`.

**Links:** Slice 1 · DevOps-SRE §5, §7 · Screen: SCR-24

### FR-OPS-02 One error shape

**Description:** Every API error has the same shape and never leaks internals.

**Details**
- Body: `{code, message, requestId}` with the codes in `SRS.md` §1.5. Raw provider errors, stack traces and SQL never reach the client. Every log line carries the request id.

**Acceptance criteria**
- **AC-OPS-02.1** · integration — Given a forced database error and a forced provider error, when the API answers, then both bodies have only `code`, `message` and `requestId`, and the request id appears in the logs.

**Links:** Slice 1 · Architecture §10 · Screen: SCR-26

### FR-OPS-03 AI usage status

**Description:** Org admins see how much of the AI budget is used.

**Details**
- Today: calls versus the daily cap, failures by error code, average and p95 time to score; last 7 days as a table.

**Acceptance criteria**
- **AC-OPS-03.1** · integration — Given 40 calls and 2 failures today with a cap of 150, when the status page loads, then it shows 40/150 and the two failures by code.

**Links:** UC-14 · Slice 7 · AI-ML §6 · Screen: SCR-24
