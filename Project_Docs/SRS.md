# SRS — Brand Compliance AI

**Status:** v0.3 (Stage 4, 2026-12-07; Stage 4 additions proposed in ADR-045 … 053) · **Owner:** KEM (PO/PM) · **Inputs:** `PRD.md` v0.3, Stage 2 documents, ADR-001 … 053
**Files of this stage:** this file · `Modules/*.md` (functional requirements and acceptance criteria) · `UseCase.md` (end-to-end scenarios) · `AC.md` (traceability, generated from the module files)

---

## 1. Introduction

### 1.1 Purpose and readers

This document states what the system must do (functional requirements, in `Modules/`) and how well (non-functional requirements, §4), with numbers and a way to measure each. It is the contract for Stage 4 (UX-UI) and Stage 5 (plan and tasks).

| Reader | Uses it for |
|---|---|
| KEM (PO/PM) | Stage 3 gate: every PRD feature has an FR, every FR a testable criterion; confirms §6.2 |
| UX-UI owner | Screens and states per FR; error messages; accessibility targets |
| Slice owners and their agents | Exact behaviour, inputs, rules, errors and acceptance criteria of their slice |
| QA owner | `AC.md` and `UseCase.md` as the test plan; NFR measurements |
| Gatekeeper | A PR is mergeable only when its AC rows have passing tests |

### 1.2 Scope

**In scope:** the six PRD modules in depth (ADR-002): asset upload and versioning with a submission record and claim register; AI scoring with three checks, score gates and explainable results; Maker-Checker review with override, reject, escalate and confirm N/A; release gates, manifest and export; campaigns, rule-pack mapping and allowed marks; team, roles, guidelines, rules and rule packs. Plus history, notifications, operations endpoints.

**Out of scope** (PRD §3.2): more than three checks; automatic approval or release; real client systems, SSO or print-vendor APIs; fetching landing pages or any user-supplied URL; video, audio, animation; editing artwork; model training; production hardening; native mobile apps; self-service sign-up.

### 1.3 Key constraints (details in §5)

- **0 VND:** free tiers and open source only (ADR-001). This drives the stack: one Cloudflare Worker, Neon Postgres, Workers KV for files (ADR-064), Queues, Gemini free tier, Better Auth, Resend.
- **Free-tier model terms:** only fictional or public material is scored (ADR-022).
- **10 ms CPU per request** on Workers Free: hashing and PDF parsing run in the browser or in R2, never in the Worker (ADR-034, ADR-036).
- **A person always decides;** the model only advises.

### 1.4 Conventions and glossary

| Code | Meaning | Defined in |
|---|---|---|
| `FR-<GROUP>-NN` | Functional requirement; codes never change once the SRS is frozen | `Modules/*.md` |
| `AC-<GROUP>-NN.n` | Acceptance criterion of FR `NN`, written once in its module file, with its test type | `Modules/*.md`, listed in `AC.md` |
| `NFR-<AREA>-NN` | Non-functional requirement | §4 |
| `UC-NN` | End-to-end use case, source of E2E tests | `UseCase.md` |
| `D-NN`, `P-NN` | Decision taken by KEM / default proposed by the agent and accepted by KEM | §6 |
| Test types | `unit`, `property`, `integration` (Worker + Neon branch + local R2), `db` (SQL on a Neon branch), `e2e` (Playwright), `a11y` (axe), `eval` (golden set) | `QA-Testing.md` §2 |

| Term | Meaning |
|---|---|
| Asset | A piece of campaign material (`AS-101`); has versions |
| Version | One uploaded file of an asset with its submission record; the unit of review (`AS-101 v3`) |
| Latest version | The asset's highest-numbered version that is not `discarded` (ADR-043) |
| Superseded | An `approved` version that is no longer the latest; it cannot be released (release gate 2) |
| Preparer | The user who uploaded the version |
| Submission record | Channel, intent, market, caption, landing link, claims of a version |
| Check / run / result | One of the three checks; one attempt round of it on a version (`RUN-…`); the stored outcome of a succeeded run |
| Band | PASS (71–100), REVIEW (31–70), FAIL (0–30), or N/A |
| Effective band | The band after a Checker override; the AI band stays stored |
| Gate (G1–G7) | Fixed code rule that adjusts the model's score (`AI-ML.md` §4.3) |
| Release gate (1–7) | Condition checked at release (FR-REL-02) |
| Rule pack | Versioned, immutable set of approved rules (`NF-PACK-SG-DIGITAL@1.0.0`) |
| Allowed mark | Third-party mark permitted in a campaign, with channels, validity and permission reference |
| Manual check | A finding the Checker must verify by hand (pixel-precise rules, landing-page terms) |

### 1.5 Reference lists

**Channels** (`asset_version.channel`) and default pack:

| Channel | Example | Default pack for Nera |
|---|---|---|
| `social` | Social post, carousel | `NF-PACK-SG-DIGITAL@1.0.0` |
| `web` | Landing page banner | `NF-PACK-SG-DIGITAL@1.0.0` |
| `email` | Email header or body image | `NF-PACK-SG-DIGITAL@1.0.0` |
| `print` | Brochure, flyer, poster | `NF-PACK-SG-PRINT@1.0.0` |
| `event` | Standee, booth panel | `NF-PACK-SG-PRINT@1.0.0` |

**Intents:** `brand_identity` (brand presence, no product), `education` (explains a topic, no offer), `product_offer` (product, rate, fee, promotion), `unclear` (runs all checks and adds a scope manual check). **Market:** `SG` only.

**Check applicability** (FR-SCORE-01, ADR-029, ADR-039):

| Check | Runs when | N/A when | Note |
|---|---|---|---|
| 01 Foreign logos | Always, if the pack has approved logo rules for the channel | No applicable rule | Allowed marks valid on the scoring date are sent |
| 02 Brand and compliance documents | Always, if the pack has approved brand rules for the channel and intent | No applicable rule | — |
| 03 MAS advertising rules | Every channel, print included | Intent `brand_identity` **and** no claims | On `print`/`event`: "FSG-03 formally covers digital media; applied to all channels by client decision" |

**Version statuses and transitions** (Architecture §5):

| From | To | Action | Who |
|---|---|---|---|
| — | `draft` | Upload, when the latest version is not `draft`, `scoring` or `in_review`; an `approved` latest becomes superseded (ADR-043) | Maker (becomes preparer) |
| `draft` | `scoring` | Submit | Preparer |
| `draft` | `discarded` | Discard | Preparer or Admin |
| `scoring` | `in_review` | All runs settled, none failed | System |
| `scoring` | `scoring_failed` | All runs settled, ≥ 1 failed; or watchdog | System |
| `scoring_failed` | `scoring` | Retry (latest version only) | Preparer or Admin |
| `in_review` | `approved` / `rejected` | Approve / Reject | Checker ≠ preparer |
| `approved` | `released` | Release (gates 1–7) | Admin ≠ preparer, ≠ approver |
| `approved` | `rejected` | Reject with reason (ADR-038) | Admin ≠ preparer |

Final: `discarded`, `rejected`, `released`. Run statuses: `pending`, `running`, `succeeded`, `failed`, `na`. Campaign: `active`, `locked`, `archived`. Rule pack: `draft`, `published`, `revoked`. Guideline: `pending`, `extracting`, `in_review`, `approved`, `failed`.

**Readable ids:** `AS-101 v3` (asset and version), `CLM-…` (claim), `RUN-…` (run), `APR-…` (approval decision), `DEC-…` (other decisions), `REL-…` (release).

**API error codes** (body `{code, message, requestId}`, FR-OPS-02):

| Code | HTTP | When |
|---|---|---|
| `VALIDATION_FAILED` | 400 | Missing or invalid field; message names the field |
| `FILE_TYPE` | 415 | Leading bytes are not PNG, JPG or PDF, or the file name says another type |
| `FILE_TOO_LARGE` | 413 | Above the size limit of that upload |
| `TOO_MANY_PAGES` | 400 | PDF above the page limit |
| `HASH_MISMATCH` | 400 | The file store refused the object: bytes ≠ browser SHA-256 (R2 only; Workers KV does not check, ADR-064) |
| `VERSION_IN_FLIGHT` | 409 | The asset's latest version is `draft`, `scoring` or `in_review` (ADR-027, ADR-043) |
| `CAMPAIGN_INACTIVE` | 409 | Campaign `locked` or `archived` |
| `NO_PACK_FOR_CHANNEL` | 409 | No published pack mapped for the version's channel |
| `INVALID_TRANSITION` | 409 | Action not allowed from the current status |
| `STALE_VERSION` | 409 | Version changed since the screen loaded |
| `NOT_OVERRIDABLE` | 409 | Override on a check citing a non-overridable rule |
| `GATE_BLOCKED` | 409 | One or more release gates failed; list included |
| `SEPARATION_OF_DUTIES` | 403 | Preparer or approver acting where not allowed |
| `FORBIDDEN` | 403 | Member without the role |
| `NOT_FOUND` | 404 | Unknown id, or not a member of its campaign |
| `RATE_LIMITED` | 429 | Sign-in or upload rate limit |
| `INTERNAL` | 500 | Anything else; details only in logs |

**Run error codes** (`check_run.error_code`, shown in plain words): `timeout`, `rate_limited`, `provider_error`, `invalid_output`, `upload_failed`, `blocked` ("AI could not assess"), `quota_reached` ("daily AI quota reached"), `file_mismatch` ("the stored file does not match the uploaded file", ADR-068).

**Size and count limits:**

| Item | Limit | Source |
|---|---|---|
| Asset file | PNG, JPG, PDF; ≤ 20 MB; PDF ≤ 20 pages | ADR-009 |
| Claim source file, override evidence | PDF, PNG, JPG; ≤ 10 MB | P-08 |
| Allowed-mark reference image | PNG, JPG; ≤ 5 MB; SVG refused | P-08 |
| Guideline | PDF; ≤ 50 MB; ≤ 200 pages | P-08 |
| Caption | ≤ 2,200 characters | P-07 |
| Override reason / reject reason | ≥ 20 / ≥ 10 characters | P-07 |
| Password | 12–128 characters | P-05 |

---

## 2. Users

### 2.1 Roles

Roles are per campaign; a person may hold several in one campaign (ADR-031). `org_admin` is a platform role.

| Role | Typical person | Purpose |
|---|---|---|
| Maker | Designer, agency contact | Prepares and submits versions; answers rejections with a new version |
| Checker | Compliance or brand reviewer | Decides on versions using the AI results |
| Admin | Campaign or marketing lead | Runs the campaign; releases or rejects approved versions; resolves escalations |
| Org admin | Platform owner at the client | Creates campaigns; owns guidelines, rules and packs; manages any campaign's members and settings |
| Campaign owner | An Admin named on the campaign | Receives release notifications and export links |

### 2.2 Permission matrix

Defined once in `packages/domain`; the API and the UI use the same table (FR-ROLE-01, FR-ROLE-03). ✓ = allowed; blank = refused with `FORBIDDEN` (or `NOT_FOUND` for non-members). Separation rules in the last column apply whatever roles the person holds.

| Action | Maker | Checker | Admin | Org admin | Separation and other rules |
|---|---|---|---|---|---|
| View campaign, assets, versions, results, history | ✓ | ✓ | ✓ | ✓ (any campaign) | Denied and blocked rows: Admin, org admin only |
| Create asset | ✓ | | | | Campaign `active` |
| Upload version | ✓ | | | | One version in flight |
| Edit submission record and claims, submit | ✓ | | | | Preparer only, `draft` only |
| Discard draft | ✓ | | ✓ | | Maker: preparer only |
| Retry scoring | ✓ | | ✓ | | Maker: preparer only; latest version only |
| Review queue | | ✓ | | | Excludes versions the user prepared |
| Approve, reject, override, confirm N/A, escalate | | ✓ | | | Not the preparer |
| Resolve escalation | | | ✓ | | Not the preparer |
| Release | | | ✓ | | Not the preparer, not the approving Checker (gate 7) |
| Reject an approved version | | | ✓ | | Not the preparer (ADR-038) |
| Download export | | | ✓ | ✓ | Owner also receives a link |
| Edit campaign settings and status, map packs, manage allowed marks | | | ✓ | ✓ | — |
| Invite members, change roles | | | ✓ (own campaign) | ✓ | Last Admin cannot be removed |
| Create campaign | | | | ✓ | — |
| Guidelines, rules, rule packs (publish, revoke) | | | | ✓ | — |
| Issue password reset link | | | | ✓ | — |
| Campaign activity, override-rate view | | | ✓ | ✓ | — |
| AI usage status, deep health check | | | | ✓ | — |

### 2.3 Separation of duties

For each version (NF-OP-02, ADR-031): the **preparer** cannot approve, reject, override, confirm N/A, escalate, resolve an escalation, reject as Admin or release it; the **approving Checker** cannot release it. Refusals answer `SEPARATION_OF_DUTIES` and write a `denied` history row. Enforced in `packages/domain` and by database triggers (FR-ROLE-04).

---

## 3. Functional requirements

### 3.1 Mapping

| File | FR group | FR codes | Count | Slice | Summary |
|---|---|---|---|---|---|
| `Modules/Asset_Versioning.md` | Assets and versions | FR-ASSET-01 … 08 | 8 | 1, 7 | Upload with integrity and one-in-flight, submission record, claims, submit, discard, view, compare, version list |
| `Modules/AI_Scoring.md` | Scoring | FR-SCORE-01 … 14 | 14 | 2 | Applicability, file once to provider, run a check, validate and verify quotes, gates, store and show, overall, retries, watchdog, Retry, pacing and cap, reuse, progress, injection |
| `Modules/Review.md` | Review decisions | FR-REVIEW-01 … 10 | 10 | 3, 7 | Queue, review screen, approve, override, reject, escalate, confirm N/A, idempotent and stale-safe decisions, override rate, keyboard and finding navigation |
| `Modules/Release.md` | Release | FR-REL-01 … 07 | 7 | 4, 7 | Release list, release with gates, blocked releases, manifest, export, lock, Admin reject |
| `Modules/Campaigns.md` | Campaigns | FR-CAMP-01 … 06 | 6 | 1, 6 | Create, settings and status, pack mapping, allowed marks, overview, create asset |
| `Modules/Access_and_Rules.md` | Sign-in | FR-AUTH-01 … 04 | 4 | 1, 6 | Sign in, invite, accept, reset |
| | Roles | FR-ROLE-01 … 04 | 4 | 3, 6 | Per-campaign roles, change roles, authorization, separation of duties |
| | Rules | FR-RULE-01 … 06 | 6 | 6 | Upload guideline, template parser, model extraction, approve rules, publish pack, revoke pack |
| `Modules/History_and_Notifications.md` | History | FR-HIST-01 … 03 | 3 | 5 | Record every action, version history, campaign activity |
| | Notifications | FR-NOTIF-01 … 02 | 2 | 7 | In-app, email |
| | Operations | FR-OPS-01 … 03 | 3 | 1, 7 | Health, error shape, AI usage |
| **Total** | | | **67** | | Acceptance criteria: see `AC.md` |

### 3.2 PRD coverage

Every PRD feature maps to at least one FR (Stage 3 exit gate).

| PRD feature | FRs |
|---|---|
| §5 Draft, submit, discard; one version in flight; version only moves forward | FR-ASSET-01, 04, 05, 08 |
| M1 Upload PNG/JPG/PDF within limits; SHA-256 at upload | FR-ASSET-01 |
| M1 Submission record: market, channel, intent, caption, landing link | FR-ASSET-02 |
| M1 Claim register | FR-ASSET-03 |
| M1 Compare with the previous version | FR-ASSET-07 |
| M1 View a version (implied by review and history) | FR-ASSET-06 |
| M2 Three checks in fixed order; applicability and N/A | FR-SCORE-01, 03, 06 |
| M2 Result carries reason, rule code, quote, evidence location, uncertainty | FR-SCORE-04, 06 |
| M2 No FAIL without a verified quote | FR-SCORE-04, 05 |
| M2 Score gates; raw and final score kept | FR-SCORE-05, 06 |
| M2 Overall result = lowest non-N/A | FR-SCORE-07 |
| M2 Technical errors are not results; bounded retries; `scoring_failed`; Retry | FR-SCORE-08, 09, 10 |
| M2 Stored with every result: model, prompt, pack, scores, findings | FR-SCORE-06 |
| §5 Scoring in the background with progress | FR-ASSET-04, FR-SCORE-13 |
| §7 Daily usage cap; file sent once (ADR-033) | FR-SCORE-02, 11, 12, FR-OPS-03 |
| M3 Review queue ordered by deadline then risk | FR-REVIEW-01 |
| M3 One review screen | FR-REVIEW-02, 10 |
| M3 Approve, override, reject, escalate, confirm N/A | FR-REVIEW-03 … 07 |
| M3 Repeated or stale decisions have no second effect | FR-REVIEW-08 |
| M3 Override-rate view | FR-REVIEW-09 |
| M4 Release with gates; blocked release records the reason | FR-REL-01, 02, 03 |
| M4 Admin rejects an approved version | FR-REL-07 |
| M4 Manifest and export | FR-REL-04, 05 |
| M4 Released versions locked | FR-REL-06 |
| M4 Owner notified in app and by email | FR-NOTIF-01, 02 |
| M5 Create campaign with owner, market, deadline, end date | FR-CAMP-01, 02 |
| M5 Rule pack per channel; allowed marks | FR-CAMP-03, 04 |
| M5 Overview of assets and progress | FR-CAMP-05, 06 |
| M6 Invite by email, roles per campaign, change roles, recorded | FR-AUTH-02, 03, FR-ROLE-01, 02 |
| M6 Invitation and password, no open sign-up, copyable link | FR-AUTH-01 … 04 |
| M6 Permissions decide UI and API | FR-ROLE-03, 04 |
| M6 Guidelines, rule approval, versioned packs | FR-RULE-01 … 06 |
| §7 History of every action with readable ids | FR-HIST-01 … 03 |
| §7 Observability and health | FR-OPS-01 … 03 |
| §8 No automatic approval; injection treated as data | FR-REVIEW-03, FR-SCORE-14 |
| §7 Security, accessibility | §4 NFR-SEC, NFR-A11Y |

---

## 4. Non-functional requirements

Each NFR has a target and a measurement. "Rehearsal" means a full run of the demo script on production. NFR rows are copied into `AC.md` §4 with their status.

### 4.1 Performance

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-PERF-01 | API response time, excluding scoring | p95 ≤ 500 ms with the database warm | `scripts/perf`: 100 requests per main read and write route on production after `/api/health/deep`; weekly from request logs |
| NFR-PERF-02 | Submit returns before scoring | p95 ≤ 1 s (FR-ASSET-04) | Integration timing; `scripts/perf` |
| NFR-PERF-03 | Time to first score | p95 ≤ 60 s from Submit to `in_review`, for the eight supplied samples, one at a time (PRD §3.3, ADR-006) | AI usage page (FR-OPS-03) during rehearsal |
| NFR-PERF-04 | First request after the database slept | ≤ 3 s (spike S5) | `scripts/perf --cold` after 10 min idle |
| NFR-PERF-05 | Worker CPU | 0 `exceeded CPU` errors (1102) across two rehearsals, sign-in included | Workers logs and Sentry |
| NFR-PERF-06 | Page load | Largest Contentful Paint ≤ 2.5 s for queue, version and review pages on desktop broadband; pdf.js loaded only when a PDF is opened | Lighthouse on the gatekeeper before the freeze and before the demo |
| NFR-PERF-07 | Upload | A 20 MB file uploads in ≤ 30 s at 10 Mbit/s upstream; hashing in the browser ≤ 2 s for 20 MB | Playwright with network throttling |

### 4.2 Security

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-SEC-01 | Authorization on the server | 0 forbidden actions succeed when every endpoint is called directly by every role and a non-member | Role × endpoint suite (AC-ROLE-03.1) |
| NFR-SEC-02 | Separation of duties | Refused in the API **and** the database for every action in §2.3 | AC-ROLE-04.1, AC-REVIEW-03.4, AC-REL-03.3 |
| NFR-SEC-03 | Sessions and sign-in | Cookie `HttpOnly`, `Secure`, `SameSite=Lax`; 7-day expiry; 5 failures per email per 15 min → `RATE_LIMITED`; no sign-up without an invitation | AC-AUTH-01.1 … 01.3 |
| NFR-SEC-04 | Browser protections | CSP without inline scripts, `frame-ancestors 'none'`; HSTS; `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`; origin check on state-changing requests | Header test in integration suite |
| NFR-SEC-05 | File handling | Type from leading bytes; signed links valid 5 min bound to user and version; downloads as attachment; PDFs in a sandboxed viewer with `isEvalSupported: false` | AC-ASSET-01.2, AC-ASSET-06.1 |
| NFR-SEC-06 | No server-side fetch of user URLs | 0 code paths fetch a landing link, claim source or other user-supplied URL | Semgrep rule in CI; review checklist |
| NFR-SEC-07 | Secrets | 0 Gitleaks findings in the repository and its history | Pre-commit and CI |
| NFR-SEC-08 | Dependencies and code patterns | 0 open high or critical OSV-Scanner findings and 0 high Semgrep findings at the freeze and at the demo | CI report |
| NFR-SEC-09 | Abuse limits | Upload rate limit per user (P-12); daily AI call cap; ≤ 2 concurrent model calls | AC-SCORE-11.1, 11.2; rate-limit test |
| NFR-SEC-10 | Untrusted content | Model text, captions and claims rendered as text only; injection cases capped at REVIEW | AC-REVIEW-02.2, AC-SCORE-14.1 |

### 4.3 Privacy and data handling

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-PRIV-01 | Model inputs | 0 names, emails, user ids or campaign names in any prompt; claim source files never sent | Prompt snapshot test (AC-SCORE-03.1) |
| NFR-PRIV-02 | Material scored | Only fictional or public files; the data notice is shown before every upload (ADR-022) | AC-ASSET-01.6; seed review |
| NFR-PRIV-03 | Provider copies | Provider file deleted when the version settles; 0 provider files older than 48 h | AC-SCORE-02.2; weekly leftover script |
| NFR-PRIV-04 | Email content | No artwork and no claim text in any email | AC-NOTIF-02.2 |
| NFR-PRIV-05 | Retention | All data kept until the project ends, then removed by `scripts/cleanup` (ADR-041) | Script dry run before the demo |

### 4.4 Reliability and availability

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-REL-01 | No stuck scoring | 0 versions in `scoring` longer than 10 min | Fault-injection tests (AC-SCORE-09.1, 09.2); query in rehearsal |
| NFR-REL-02 | No lost or half writes | 0 lost decision or release writes; every multi-row change in one transaction | `db` tests; rehearsal history check |
| NFR-REL-03 | Repeat-safe actions | Upload, submit, every decision and release are idempotent by key | AC-ASSET-04.3, AC-REVIEW-08.1, AC-REL-02.2 |
| NFR-REL-04 | Demo script | Passes twice in a row on production, including a rejection loop, a forced scoring failure with Retry, and a blocked release | Rehearsal log |
| NFR-REL-05 | Availability | Liveness ≥ 99% over the 14 days before the final demo | Free uptime monitor on `/api/health`, 5-min interval |
| NFR-REL-06 | Backup | `pg_dump` and R2 export before each rehearsal and the final demo; one restore to a Neon branch tested, done within one working day | Runbook record |
| NFR-REL-07 | Side effects never block | A failed email or provider delete never blocks or undoes the main action | AC-NOTIF-02.1, AC-AUTH-02.2 |

### 4.5 Capacity and scalability

The demo is small; the targets keep it inside free tiers with margin.

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-CAP-01 | Demo load | 10 concurrent users, 5 campaigns, 200 versions, 5,000 history rows with NFR-PERF-01 met | Seed script + `scripts/perf` |
| NFR-CAP-02 | Database compute | ≤ 60 CU-hours in any month (of 100) | Neon usage page, weekly |
| NFR-CAP-03 | Workers, Queues, R2 | ≤ 20% of daily free requests and queue operations on a rehearsal day; R2 ≤ 2 GB | Cloudflare dashboard after rehearsal |
| NFR-CAP-04 | AI quota | Rehearsal finishes without `quota_reached`; scoring failures from provider limits ≤ 5% of runs | AI usage page |

### 4.6 Accessibility

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-A11Y-01 | WCAG 2.2 AA on main screens | 0 serious or critical axe violations on sign-in, queue, version, review, comparison, release and history pages | axe in Playwright (AC-REVIEW-02.3) |
| NFR-A11Y-02 | Keyboard and non-visual use | Every action keyboard-operable with visible focus; band shown as text and colour; evidence regions listed as text; text contrast ≥ 4.5:1 | Keyboard-only E2E of UC-04; manual check with a screen reader once before the freeze |
| NFR-A11Y-03 | Zoom | Review screen usable at 200% zoom on a 1280 px window without losing content | Manual check, recorded in `AC.md` |
| NFR-A11Y-04 | Motion safety and status announcements | Under `prefers-reduced-motion: reduce`, movement animations are replaced by instant changes or fades ≤ 150 ms; nothing flashes > 3 times/s (WCAG 2.3.1); async scoring state transitions and error banners announce via ARIA live regions (ADR-052) | Playwright with `reducedMotion: 'reduce'` and live-region assertions in `e2e/a11y.spec.ts` |

### 4.7 Compatibility

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-COMP-01 | Browsers | Latest two versions of Chrome, Edge, Firefox and Safari on desktop | E2E on Chromium for every PR; Firefox and WebKit weekly and before the freeze |
| NFR-COMP-02 | Screen sizes | Review and comparison screens ≥ 1280 px; other pages readable and usable down to 375 px | Playwright viewports |
| NFR-COMP-03 | Files and text | PNG, JPG and PDFs that pdf.js renders; Vietnamese rule text shown correctly (UTF-8, NFC) | Golden-set files; E2E on a rule with diacritics |

### 4.8 AI quality

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-AIQ-01 | Agreement with expected results | ≥ 80% of asset × check pairs, N/A included (ADR-006) | Golden-set live run (`evals/`) |
| NFR-AIQ-02 | No false pass | 0 known-bad samples with an overall PASS | Golden-set live run |
| NFR-AIQ-03 | Explainability | 100% of scored checks have a reason and a rule reference; 100% of FAILs have a verified quote | Query on stored results |
| NFR-AIQ-04 | Injection | 100% of injection cases end at REVIEW or worse with the flag set | AC-SCORE-14.1 |
| NFR-AIQ-05 | Output validity | ≤ 2% of model calls fail schema validation | Golden-set live run |
| NFR-AIQ-06 | Reproducibility | 100% of results store model id, prompt version, schema version and pack version | AC-SCORE-06.1 |

### 4.9 Maintainability and observability

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-MAINT-01 | Domain rules tested | Stryker mutation score ≥ 70% on `packages/domain` | Weekly and before the freeze |
| NFR-MAINT-02 | Traceability | 100% of AC rows have a passing test before the demo | `AC.md` status |
| NFR-MAINT-03 | Code quality | TypeScript strict; 0 lint errors; no undocumented breaking API change | CI; oasdiff |
| NFR-MAINT-04 | Onboarding | A team member who did not write it runs the app locally from the README in ≤ 30 min | Dry run before the freeze |
| NFR-OBS-01 | Traceable errors | Every server error reaches Sentry with `requestId`; consumer logs carry `versionId` and `runId` | AC-OPS-02.1 |
| NFR-OBS-02 | Health without cost | Liveness never queries the database; scheduled work queries it at most hourly when idle | AC-OPS-01.1, AC-SCORE-09.3 |

### 4.10 Cost

| Code | Requirement | Target | How measured |
|---|---|---|---|
| NFR-COST-01 | Zero spend | 0 VND; no paid plan or add-on enabled on any service | Weekly checklist of each service's billing page |

---

## 5. Constraints

### 5.1 Technical

| Constraint | Effect on requirements |
|---|---|
| Workers Free: 10 ms CPU per request, 128 MB memory, 100,000 requests per day | No hashing, PDF parsing, image processing or ZIP in the Worker: SHA-256 and page text in the browser, integrity checked by R2 (ADR-034, ADR-036); export is three files, not an archive (FR-REL-05) |
| Password hashing measured at ~260 ms CPU locally (spike S8) | Sign-in watched for CPU-limit errors in rehearsal; fallbacks in ADR-037 (NFR-PERF-05) |
| Neon Free: 100 CU-hours per month, autosuspend after 5 min, 10 branches | Nothing wakes the database on a short timer: liveness without the database, hourly sweep, watchdog by delayed queue message (ADR-035) |
| Queues Free: 10,000 operations per day, 24 h retention, delays ≤ 24 h | Two messages per Submit; the database rows are the job state; sweep re-sends lost work |
| Gemini free tier: per-minute and per-day limits; Files API keeps files 48 h | Pacing, concurrency 2, daily cap, file sent once and deleted (FR-SCORE-02, 11) |
| Resend free plan | Invitation and reset links also shown in the app; email failure never blocks (ADR-042) |
| Stack fixed by ADRs 013–021 and 033–037 | TypeScript monorepo, Hono, React/Vite, Drizzle, Better Auth |

### 5.2 Legal and regulatory

- **MAS FSG-03** (*Guidelines on Standards of Conduct for Digital Advertising Activities*, effective 25 March 2026) is the source for Check 03. It formally covers digital media; applying it to print and event material is the client's choice (ADR-039). The system supports a human review; it does not give a legal opinion, and no result is an approval.
- **Model provider terms:** on the Gemini free tier, submitted content may be used to improve Google's products and reviewed by people. Only fictional or public material is scored (ADR-022); real client artwork needs a paid or other provider, switchable by configuration.
- **Personal data (Singapore PDPA):** the demo holds only team members' and fictional users' names and emails; no personal data goes to the model (NFR-PRIV-01).
- **Third-party marks** in the samples are used only to test detection; allowed marks need a permission reference (FR-CAMP-04).
- **Licences:** dependencies under permissive open-source licences; the client's sample files are used only for this project.

### 5.3 Budget

0 VND beyond the team's agent subscriptions (ADR-001). No paid plans, no card-required trials, no custom domain (`workers.dev`). A feature that needs spending is redesigned or dropped.

### 5.4 Time and team

- No fixed demo date (ADR-005); work is sequenced by priority in slices (PRD §12). If the client sets a date, Stage 5 plans backwards from it.
- Seven people including the Leader; each slice has one owner and goes through the single gatekeeper.
- The SRS is frozen with the other documents as `docs-v1.0` before the prototype; FR and AC codes never change after the freeze (new ones may be added).

---

## 6. Decisions and defaults (Stage 3 gate)

### 6.1 Decisions taken

| ID | Question | Decision | Changed |
|---|---|---|---|
| D-01 | Can a new version start while the latest is `approved`? (ADR-027 counted `approved` as in flight, so the client's test case WF-03, "Admin tries to release v2 while v3 exists", could never happen.) | **Yes** (KEM, 2026-12-07, **ADR-043**). In flight = `draft`, `scoring`, `in_review`. A newer version supersedes the approved one, which stays `approved` but cannot be released (gate 2). Latest version = highest number not `discarded`. Admins are notified when an approval is superseded | ADR-027 (refined), PRD §5 and Module 4, Architecture §5 and §8, Data.md §4, QA-Testing §4.2, FR-ASSET-01 and 08, FR-REL-01 and 02, FR-NOTIF-01, UC-08 |

### 6.2 Defaults accepted at the gate

Proposed by the agent while writing the SRS and **accepted by KEM on 2026-12-07, all 20 as written** (ADR-044). They are requirements now and appear in the module files as stated; changing one needs a new ADR.

| ID | Topic | Default | Where |
|---|---|---|---|
| P-01 | G5 trigger | G5 caps a check at REVIEW only when a `manual_check` finding exists (the model cannot confirm an element governed by a `needs_manual` rule), not merely because such a rule is in the pack; otherwise no asset with a logo could ever PASS. Amended by ADR-071: on social and web a pixel rule that the browser did not measure also gives a `manual_check` finding | FR-SCORE-05, `AI-ML.md` §4.3 |
| P-02 | Manual checks before Approve | Every `manual_check` finding must be ticked by the Checker; the ticked list is stored with the approval | FR-REVIEW-02, 03 |
| P-03 | Escalation | Approve refused while escalated, Reject allowed; resolved by a campaign Admin who is not the preparer | FR-REVIEW-06 |
| P-04 | Password reset | An org admin issues a single-use link valid 24 h (shown to copy and emailed); no self-service reset | FR-AUTH-04 |
| P-05 | Sign-in policy | Sessions 7 days; 5 failures per email in 15 min → 15-min block; password 12–128 characters, not the email, not a common password | FR-AUTH-01, 03 |
| P-06 | Invitations | Single-use, stored hashed, valid 7 days; existing users gain the roles on acceptance | FR-AUTH-02, 03 |
| P-07 | Text limits | Caption ≤ 2,200; override reason ≥ 20; Checker reject and Admin reject ≥ 10; escalation and resolution comment required | FR-ASSET-02, FR-REVIEW-04 … 06, FR-REL-07 |
| P-08 | Other file limits | Claim source and override evidence ≤ 10 MB (PDF, PNG, JPG); allowed-mark image ≤ 5 MB (PNG, JPG; SVG refused); guideline PDF ≤ 50 MB and ≤ 200 pages | FR-ASSET-03, FR-REVIEW-04, FR-CAMP-04, FR-RULE-01 |
| P-09 | AI call limits | Timeout 90 s; lease 150 s; 5 attempts with back-off ≈ 10, 40, 80 and 120 s ± 20% (ADR-074); 429 retry hint honoured; 2 concurrent calls; daily cap 150 calls to start; 60 s pause after repeated 429s | FR-SCORE-03, 08, 11 |
| P-10 | Quote verification | ≥ 15 characters and similarity ≥ 0.90 after normalisation (configurable) | FR-SCORE-04 |
| P-11 | File links | Signed, bound to user and version, valid 5 min | FR-ASSET-06 |
| P-12 | Upload rate limit | 30 uploads per user per hour → `RATE_LIMITED` | NFR-SEC-09 |
| P-13 | Review queue order | Review deadline, then overall result (FAIL first), then time in review | FR-REVIEW-01 |
| P-14 | Email events | Invitation, password reset, rejection (Checker or Admin), escalation, release; everything else in-app only; email stops above a daily threshold below the provider's free limit | FR-NOTIF-02 |
| P-15 | Who sees denied attempts | Admins and org admins; other members see the version's normal history | FR-HIST-02 |
| P-16 | Retry | Preparer or a campaign Admin; latest version only; only failed checks re-run | FR-SCORE-10 |
| P-17 | Locked campaign | `locked` stops new versions, submissions **and releases** (release gate 4 requires `active`, as in ADR-032); reviews continue; can be unlocked | FR-CAMP-02, FR-REL-02 |
| P-18 | Progress refresh | 2 s, 4 s, 8 s, then every 15 s; stops when scoring ends | FR-SCORE-13 |
| P-19 | Deep health check | Org admins only | FR-OPS-01 |
| P-20 | Reuse of identical results | Same file hash, check, pack version, prompt version and model id → result reused, marked `reused` | FR-SCORE-12 |
