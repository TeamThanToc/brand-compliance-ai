# Module 1 — Asset upload and versioning

**Codes:** FR-ASSET-01 … 08 · **Status:** v0.2 (Stage 4, 2026-12-07) · **Source:** PRD §5, §6 Module 1 · ADR-009, 022, 027, 034, 049
Related: `SRS.md` (reference lists, error codes, NFRs), `UseCase.md`, `Data.md` §3.3, `Architecture.md` §5 and §9.

Conventions for every module file: each FR has a fixed code, a short description, detailed rules, acceptance criteria (`AC-…`, Given/When/Then, with the planned test type) and links. "Slice" is the delivery order from PRD §12. Screens are assigned at Stage 4 in `UX-UI.md`.

---

## FR-ASSET-01 Upload a new version

**Description:** A Maker uploads a file to an asset; the system stores it as the next version in `draft`.

**Details**
- Who: a member with the `maker` role in the asset's campaign. The uploader is recorded as the version's **preparer**.
- Accepted files: PNG, JPG, PDF; ≤ 20 MB; PDF ≤ 20 pages (ADR-009). The type is checked from the file's leading bytes, not its name. The page count of a PDF is read in the browser with pdf.js and recorded as reported by the browser; the server checks type and size but does not parse PDFs, so the count is advisory (ADR-054, accepted risk AR-1 in `Cybersecurity.md`).
- Before sending, the browser computes the file's SHA-256; the Worker passes it to the file store and the hash is stored on the version. R2 refused an object whose bytes did not match (ADR-034); Workers KV, used since ADR-064, records the hash without checking it, and the Worker refuses an upload whose byte count differs from its declared size.
- The upload screen shows the data notice: "Only fictional or public material. Files are sent to a third-party AI service whose free tier may use them to improve its products." (ADR-022).
- **One version in flight:** refused with `VERSION_IN_FLIGHT` while the asset's latest version is `draft`, `scoring` or `in_review` (ADR-027, refined by ADR-043). An `approved` latest version does not block: the new version supersedes it, it can no longer be released (release gate 2), and campaign Admins are notified (FR-NOTIF-01).
- Version numbers are allocated n+1 under a lock and never reused; a discarded version keeps its number.
- The campaign must be `active`; otherwise `CAMPAIGN_INACTIVE`.
- The request carries an idempotency key; a repeat with the same key returns the first version.

**Acceptance criteria**
- **AC-ASSET-01.1** · integration — Given an asset whose latest version is v2 `released`, when its Maker uploads a 3 MB PNG, then v3 is created in `draft` with the preparer, SHA-256, MIME type and size recorded.
- **AC-ASSET-01.2** · integration — Given a 21 MB PDF, a PDF whose page count is reported as 21 or a `.png` file whose bytes are a PDF, when it is uploaded, then it is refused with `FILE_TOO_LARGE`, `TOO_MANY_PAGES` or `FILE_TYPE` and nothing is stored.
- **AC-ASSET-01.3** · integration — Given an upload the file store refuses (with R2, a browser hash that does not match the bytes, answered `HASH_MISMATCH`; with Workers KV, a byte count that differs from the declared size, ADR-064), when the file is uploaded, then the API refuses it and no version row exists.
- **AC-ASSET-01.4** · db — Given the asset's latest version is `in_review`, when another upload is attempted, then the API and the database both refuse it (`VERSION_IN_FLIGHT`).
- **AC-ASSET-01.5** · integration — Given two uploads to the same asset at the same moment, when both complete, then at most one is accepted while the other gets `VERSION_IN_FLIGHT`, and version numbers are never duplicated.
- **AC-ASSET-01.6** · e2e — Given the upload screen, when it opens, then the data notice is visible before a file can be chosen.
- **AC-ASSET-01.7** · integration — Given the asset's latest version v2 is `approved`, when its Maker uploads a file, then v3 is created in `draft`, v2 stays `approved` and is reported as superseded, and the campaign Admins get a notification (ADR-043).

**Links:** UC-01, UC-08 · Slice 1 · Data: `asset_version` · ADR-009, 022, 027, 034, 043 · Screen: SCR-07, SCR-08

## FR-ASSET-02 Fill the submission record

**Description:** While a version is in `draft`, its preparer records where and why the asset will be used.

**Details**
- Fields: **channel** (required; list in `SRS.md` §1.5), **intent** (required; list in `SRS.md` §1.5), **market** (default: the campaign's market, `SG`), **caption** (optional, ≤ 2,200 characters), **landing link** (optional; `https://` only; stored as text and **never fetched**, Cybersecurity T13).
- Editable by the preparer only, and only in `draft`. After Submit the record is frozen (database trigger).
- Each save writes a history row with the changed fields.

**Acceptance criteria**
- **AC-ASSET-02.1** · integration — Given a `draft` version, when its preparer saves channel `social`, intent `product_offer` and a caption, then the values are stored and a history row lists the changed fields.
- **AC-ASSET-02.2** · db — Given a version in `scoring`, when any submission field is changed through the API or directly in SQL, then the change is refused.
- **AC-ASSET-02.3** · integration — Given a landing link `http://…` or `javascript:…`, when it is saved, then it is refused with `VALIDATION_FAILED`; a valid `https://` link is stored and no request is made to it.
- **AC-ASSET-02.4** · integration — Given a user who is a Maker in the campaign but not the preparer, when they edit the record, then the API answers `FORBIDDEN`.

**Links:** UC-01 · Slice 1 · Data: `asset_version` · NF-OP-03 · Screen: SCR-09

## FR-ASSET-03 Keep the claim register

**Description:** The preparer lists each quantified claim in the asset with its source, limits and validity (NF-AD-02).

**Details**
- Each claim: text (required), source reference (required), optional source file (PDF, PNG, JPG ≤ 10 MB), limits or conditions, valid until, location in the asset (page and short description). Readable id `CLM-…`.
- Add, edit and remove only in `draft`, only by the preparer.
- Claims are sent to Checks 02 and 03 as data; source files are **not** sent to the model (Cybersecurity §4).
- A claim with no source reference cannot be saved; a missing claim the model detects in the artwork becomes a `missing_evidence` finding (gate G4).
- Any member of the campaign can download a claim's source file (`GET /api/versions/:versionId/claims/:claimId/source`), so the Checker and the Admin can check the source (ADR-067).

**Acceptance criteria**
- **AC-ASSET-03.1** · integration — Given a `draft` version, when the preparer adds "0% interest for 30 days" with a source reference and a valid-until date, then a claim `CLM-…` is stored on that version.
- **AC-ASSET-03.2** · integration — Given a claim without a source reference, when it is saved, then it is refused with `VALIDATION_FAILED`.
- **AC-ASSET-03.3** · db — Given a submitted version, when a claim is added, edited or removed, then the change is refused.
- **AC-ASSET-03.4** · integration — Given a claim with a source file, when a member of the campaign requests it, then the stored file is returned as a download; when a user outside the campaign requests it, then it is refused.

**Links:** UC-01 · Slice 1 · Data: `claim` · NF-AD-02 · Screen: SCR-09

## FR-ASSET-04 Submit a version for scoring

**Description:** The preparer submits a complete `draft`; scoring starts in the background and the call returns at once.

**Details**
- Guards: version is `draft` and is the asset's latest; channel and intent set; campaign `active`; a rule pack is mapped for the channel (`NO_PACK_FOR_CHANNEL` otherwise).
- In one transaction: status `scoring`, `submitted_at`, check runs created (FR-SCORE-01), history row. After commit, the work and watchdog messages are sent (FR-SCORE-09).
- Idempotent: a repeat with the same key returns the same result and creates no second set of runs (NF-OP-09, WF-06).
- The response returns in ≤ 1 s (p95) regardless of scoring time.
- Before the request, the browser measures the pixel rules on every page of a social or web asset and sends the readings in the optional body (ADR-071). Measuring never stops a submission: what was not measured ends in REVIEW (FR-SCORE-05). The readings are kept on the history row of the submission.

**Acceptance criteria**
- **AC-ASSET-04.1** · integration — Given a complete `draft`, when its preparer submits, then the version is `scoring`, three runs exist (pending or N/A), and the response arrives before any model call finishes.
- **AC-ASSET-04.2** · integration — Given a draft without intent, or a campaign with no pack for the channel, when it is submitted, then it is refused with `VALIDATION_FAILED` or `NO_PACK_FOR_CHANNEL` and stays `draft`.
- **AC-ASSET-04.3** · integration — Given the same submit request sent twice with one idempotency key, when both arrive, then one set of runs exists and both responses are identical.
- **AC-ASSET-04.4** · integration — Given a user who is not the preparer, when they submit, then the API answers `FORBIDDEN`.
- **AC-ASSET-04.5** · integration — Given a submission with readings of pixel rules, when it is accepted, then the readings of existing pages are on the history row of the submission; a submission without a body is accepted too, and a body that does not fit the contract is refused with `VALIDATION_FAILED`.

**Links:** UC-01 · Slice 1 · Data: `asset_version`, `check_run` · ADR-027, 071 · NF-OP-01, NF-OP-09 · Screen: SCR-09

## FR-ASSET-05 Discard a draft

**Description:** A draft uploaded by mistake can be discarded; it stays in history.

**Details**
- Who: the preparer or a campaign Admin. Only `draft` versions. Optional reason.
- `discarded` is final; the file and record stay readable in history; a new version may then be uploaded.

**Acceptance criteria**
- **AC-ASSET-05.1** · integration — Given a `draft` v4, when its preparer discards it, then v4 is `discarded`, remains visible in the asset's version list, and a new upload creates v5.
- **AC-ASSET-05.2** · integration — Given a version in `scoring`, when discard is attempted, then it is refused with `INVALID_TRANSITION`.
- **AC-ASSET-05.3** · e2e — Given a draft on screen, when its preparer discards it, then the asset page opens with the discarded version in its list and the button to upload the next one.

**Links:** UC-01 · Slice 1 · Data: `asset_version` · ADR-027 · Screen: SCR-09

## FR-ASSET-06 View a version

**Description:** Members of the campaign can open any version: artwork, submission record, claims, status, results and history.

**Details**
- Images are shown as images; PDFs with pdf.js (`isEvalSupported: false`) in a sandboxed frame (Cybersecurity T8).
- Files are fetched through short-lived links: a Worker route that checks the session and a signature bound to user and version, valid 5 minutes (Cybersecurity T9). Downloads use `Content-Disposition: attachment`.
- Non-members get `NOT_FOUND` (the version's existence is not revealed). Org admins can open versions of every campaign (`SRS.md` §2.2).

**Acceptance criteria**
- **AC-ASSET-06.1** · integration — Given a member of the campaign, when they request a file link, then the link works for that user for 5 minutes and fails afterwards or for another user.
- **AC-ASSET-06.2** · integration — Given a user who is not a member of the campaign, when they open a version by id, then the API answers `NOT_FOUND`.
- **AC-ASSET-06.3** · e2e — Given a PDF version, when it is opened, then each page renders in the viewer and the submission record, claims and status are shown beside it.

**Links:** UC-02, UC-04 · Slice 1 · Cybersecurity T8, T9 · Screen: SCR-10, SCR-13, SCR-26

## FR-ASSET-07 Compare a version with the previous one

**Description:** Side-by-side comparison of a version and the version before it (NF-OP-04).

**Details**
- Shows both artworks side by side (same page), and lists differences in caption, landing link, claims (added, removed, changed), results per check (band and score) and findings (new, resolved).
- Supports synchronized pan, zoom and page navigation across both panes (with a lock/unlock toggle) plus an opacity overlay mode in the browser, with zero extra Worker calls (ADR-049).
- Available for any version with a predecessor; read-only.

**Acceptance criteria**
- **AC-ASSET-07.1** · e2e — Given v2 `rejected` and v3 in review with a changed caption and one claim removed, when the comparison opens, then both artworks are side by side and the caption change and the removed claim are listed.
- **AC-ASSET-07.2** · unit — Given two sets of findings, when they are compared, then findings are classed as new, resolved or unchanged by rule code and check.
- **AC-ASSET-07.3** · e2e — Given a multi-page v2 and v3 open in comparison mode with sync locked, when the reviewer turns to page 2 and zooms to 150%, then both panes move to page 2 at 150%, and switching to overlay mode blends both artworks in the browser without extra API calls.

**Links:** UC-05 · Slice 7 · NF-OP-04 · ADR-049 · Screen: SCR-11

## FR-ASSET-08 List the versions of an asset

**Description:** An asset page lists every version with number, status, preparer, dates and overall result.

**Details**
- Newest first; shows which version is the latest (highest number not `discarded`, ADR-043); an `approved` version that is not the latest carries the label **Superseded**; each row links to the version and its history.
- The "New version" action is shown only when FR-ASSET-01 would accept it.

**Acceptance criteria**
- **AC-ASSET-08.1** · e2e — Given an asset with v1 `rejected`, v2 `discarded` and v3 `in_review`, when the asset page opens, then all three appear newest first with status and overall result, and "New version" is hidden.
- **AC-ASSET-08.2** · unit — Given versions v2 `approved`, v3 `discarded` and then v4 `draft`, when the latest version is computed, then it is v4 and v2 is superseded; after v4 is discarded, v2 is the latest again and no longer superseded.

**Links:** UC-05 · Slice 1 · Screen: SCR-07
