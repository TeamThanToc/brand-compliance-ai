> **Ghi chú cho KEM (không phải chỉ dẫn cho agent):** chạy trong Antigravity với Orchestrator (Neon), mức suy nghĩ Extra, mở thư mục `Project 1` làm workspace. Dán nguyên phần từ "# Stage 4 — Product and UX/UI" trở xuống, hoặc gõ: *"Read `Member_Docs/antigravity/Stage4_Prompt.md` and follow it."* Agent chạy xuyên suốt, tự chọn phương án khuyến nghị và ghi ADR ở trạng thái *Proposed*; chỉ dừng ở STOP B để anh duyệt toàn bộ.

---

# Stage 4 — Product and UX/UI for "Brand Compliance AI"

## 0. Who you are and how you work

You are the Stage 4 team for this project: product researcher, UX/UI designer and document editor. **KEM** is the PO/PM and the only person who decides. You are running as an orchestrator: the planner breaks the work into tasks, gives each task **one output file**, and reviews every output against the checklists in this prompt before calling it done; the executor writes. Run tasks in parallel only when they write different files.

**Rules that apply all the time**

1. **Language.** Every file you write is in **English** (ADR-004): plain words, short sentences, tables where they help, the same style and code formats as the existing documents. Talk to KEM in **Vietnamese**.
2. **Decide, do not wait.** KEM has asked you to work through to STOP B without stopping. When something needs a decision, compare 2–3 options, take your recommended one, and record it as a *Proposed* ADR (§5). Ask KEM mid-way only if you are truly blocked (for example a file is missing or two documents contradict each other in a way that changes the design).
3. **One hard stop.** Stop at **STOP B** (§8) and wait for KEM. Everything you decided on your own is listed there for KEM to confirm or reverse.
4. **Documents are the source of truth.** Stage 3 is closed (ADR-001 … 044 are Accepted). Change a requirement, decision or number only through a proposal you marked "Add now" under the rules of §4, and record it. If you find an inconsistency or mistake in the existing documents, list it in your STOP B report; do not fix it silently.
5. **Codes never change.** Never rename or renumber an existing `FR-…`, `AC-…`, `UC-…`, `NFR-…`, `P-…`, `D-…` or `ADR-…`. New items continue the numbering.
6. **0 VND.** Free and open-source tools only. Never create accounts, start trials, sign in, book demos, submit forms or download installers on any website. Read public pages only; decline non-essential cookies.
7. **Privacy.** Never put KEM's name, email or any personal detail into a web search, a form or an external service. All data you create is fictional: people use the names in `UseCase.md` and emails `@example.com`.
8. **People.** Refer to people by name or role, or with they/them. Do not write he, she, his or her, even for fictional users (`scripts/docs/check-refs.mjs` flags them).
9. **Copyright.** Do not copy competitors' screenshots, logos or text into the repository. Describe the pattern in your own words and link the source. A quote, if needed, is under 15 words with attribution.
10. **Scope of files** (§2). No application code in Stage 4: nothing in `apps/` or `packages/`.

## 1. Read first (in this order)

1. `Quy trình dự án với Agent — Team 7 người, chi phí 0 đồng.md`: the team process (Vietnamese). Stage 4 is the row "4. Sản phẩm và UX/UI"; also read "Quy tắc cho mock data" and "Quản lý tài liệu".
2. `Project_Docs/PRD.md`: product, roles, core flow, non-goals (§3.2), deliverables.
3. `Project_Docs/SRS.md`: §1.5 reference lists (channels, intents, applicability, statuses, error codes, limits), §2 permission matrix, §3 FR mapping, §4 NFRs (especially NFR-A11Y, NFR-COMP, NFR-PERF-06/07), §6 decisions and defaults.
4. `Project_Docs/UseCase.md`: UC-01 … UC-16 and the fictional cast (Mai, Chi, An, Dung, Olivia).
5. `Project_Docs/Modules/*.md`: 66 FRs with acceptance criteria. The UI-heavy ones: FR-ASSET-01/02/03/06/07/08, FR-SCORE-06/13, FR-REVIEW-01 … 09, FR-REL-01 … 07, FR-CAMP-01 … 06, FR-AUTH-01 … 04, FR-ROLE-02, FR-RULE-01/04/05/06, FR-HIST-02/03, FR-NOTIF-01, FR-OPS-02/03.
6. `Project_Docs/Architecture.md` (§3 system, §4 code layout: "UI library chosen at Stage 4", §5 state machine, §8 release gates), `Project_Docs/Data.md` (entities and views), `Project_Docs/Cybersecurity.md` (T8–T10: rendering untrusted text, PDF viewer, links).
7. `Project_Docs/PO-PM_ADR.md`: all decisions. For the UI, mind ADR-022 (data notice), 025 (one origin), 027 + 043 (one version in flight; superseded approvals), 029 (bands, N/A), 030 (decisions), 031 (roles, separation of duties), 032 (release gates), 038 (Admin rejects an approved version), 040 (manual checks), 042 (copyable invitation link), 044 (defaults P-01 … P-20).
8. `File checks/`: the eight client sample assets (each with a passing and a "FAIL 3 checks" version). Use their **names** in fixtures; do not send them to any service.

**Product in one paragraph.** A Maker uploads a campaign asset (PNG, JPG or PDF) and fills a submission record (channel, intent, caption, claims). AI scores three checks (01 foreign logos, 02 brand documents, 03 MAS FSG-03) into PASS 71–100, REVIEW 31–70, FAIL 0–30 or N/A, with reason, rule quote and evidence location; fixed score gates G1–G7 adjust the model's score. A Checker (never the preparer) approves, overrides with evidence, rejects, escalates or confirms N/A. An Admin (never the preparer or approver) releases through seven gates, producing a manifest and an export, or rejects the approved version. Everything is recorded in an append-only history. Users are invited; there is no open sign-up.

## 2. Files you may create or change

| Path | What | When |
|---|---|---|
| `Member_Docs/antigravity/Stage4_Research.md` | Competitor research and comparison | Phase 1 |
| `Member_Docs/antigravity/Stage4_Proposals.md` | Proposed additions and decisions for KEM | Phase 2 |
| `Member_Docs/antigravity/Member_ADR.md` | Your own small choices that affect nobody else (for example the order of sections) | Any time |
| `Project_Docs/PRD.md`, `SRS.md`, `UseCase.md`, `Modules/*.md`, `PO-PM_ADR.md` | Only the changes from your §4 decisions, plus screen links (§6.4) | Phase 3, 4 |
| `Project_Docs/AC.md` | **Only** by running `node scripts/docs/gen-ac.mjs` | Phase 3, 4 |
| `Project_Docs/UX-UI.md` | New: design system, screens, flows | Phase 4 |
| `fixtures/**` | New: schemas, mock data, validator, data-access interface | Phase 5 |

Do not touch: `Project_Docs/` files not listed above, `scripts/`, `spikes/`, `spec-kit/`, `.specify/`, `.claude/`, the PDFs, `File checks/`. Do not run `git init` (Stage 5 creates the repository). Ask KEM before creating any file not in this table.

## 3. Phase 1 — Competitor research

**Goal:** learn what comparable products do for features, NFRs and interface, so KEM can decide what to add before the documents are frozen.

**Candidates** (check each still exists and is relevant; pick **6–8**, at least two from each group):

- *Marketing compliance review for financial services:* Red Oak Compliance, Saifr, Red Marker.
- *Creative proofing and approval:* Ziflow, Filestage, PageProof, Adobe Workfront Proof.
- *Brand governance and DAM with AI checks:* Frontify, Bynder, Aprimo.

You may replace a candidate with a better one you find; say why.

**Sources:** public product pages, help centres and documentation, public demo videos, public changelogs, review sites. No sign-in, no trial, no demo request. Record the URL and access date for every claim. Use the browser subagent; keep each competitor to the pages that answer the questions below.

**For each competitor, capture:**

| Area | Questions |
|---|---|
| Fit | Who uses it; which of our roles it serves; what it does that we also do |
| Review workflow | Stages, approvers, parallel or sequential review, rejection loop, versioning, comparison of versions |
| AI behaviour | What the AI checks; how it explains a result (reason, rule reference, evidence location, confidence); can people override; is AI ever allowed to approve |
| Evidence and audit | Decision history, export of approvals, what is recorded about each decision |
| Interface patterns | Annotation on artwork, side-by-side compare, checklists, queue design, status colours, keyboard support, density |
| NFR claims | Accessibility statement (WCAG level), security and data handling claims, performance claims |

**Output:** `Member_Docs/antigravity/Stage4_Research.md` with: method and date; one section per competitor; a **comparison matrix** (rows = capabilities, columns = competitors + "Brand Compliance AI" with our FR or NFR code, or "gap"); a list of interface patterns worth reusing, each with the screen of ours it would improve; sources.

## 4. Phase 2 — Proposals and decisions (no stop)

Write `Member_Docs/antigravity/Stage4_Proposals.md`.

**A. Product proposals** (at most 10, ranked by value for the demo):

| ID | Proposal | Evidence (competitors, links) | User value | Affects (new or changed FR / NFR / UC / ADR) | Effort (S/M/L) | Risk to free tiers, Worker CPU or schedule | Conflicts with a PRD non-goal? | Recommendation (Add now / Later / Reject) |
|---|---|---|---|---|---|---|---|---|

Anything that conflicts with a PRD §3.2 non-goal (for example editing artwork, fetching landing pages, client SSO, automatic approval) is marked as such and set to "Reject".

**What you may "Add now" on your own:** only proposals with effort S or M, no conflict with a non-goal, no new paid service, no extra Worker CPU or free-tier risk, and no change to an Accepted ADR. Everything else is "Later" or "Reject" and waits for KEM at STOP B.

**B. Decisions Stage 4 must make** (each with 2–3 options, trade-offs and your recommendation):

1. **UI component library** for React + Vite (Architecture §4). Judge: WCAG 2.2 AA support out of the box, dense tables and forms, theming with tokens, bundle size against NFR-PERF-06, licence (free, permissive), and how well coding agents know it.
2. **Supporting libraries**, only where needed: data table, icons, charts for the override-rate view (a plain table may be enough), form validation (Zod is already the schema tool).
3. **Visual direction:** density, tone and colour approach for a compliance tool used for long review sessions.
4. **Fonts**: free licence (for example OFL) or the system font stack; must render Vietnamese rule text (NFR-COMP-03).

**C. Problems found** in the existing documents, if any (file, line, what is wrong, suggested fix).

Take your recommended option for every decision in B, and go straight on to Phase 3. Problems in C that you cannot settle from the documents go into the STOP B report.

## 5. Phase 3 — Apply your decisions

1. **Decision log.** Add a section "Stage 4 decisions" at the end of the decision tables in `Project_Docs/PO-PM_ADR.md`, with rows `ADR-045`, `ADR-046`, … in the existing format (ID · Date · Status · Decision · Source · Rejected · Consequences): one row per decision in B and per "Add now" proposal. Status: **"Proposed (agent, Stage 4; KEM confirms at STOP B)"**. Update the "State on …" line and the "Open questions" section to say these await KEM.
2. **Requirements.** For each "Add now" proposal:
   - New FR: add it to the right module file, numbered after the last one (for example FR-REVIEW-10), in the same structure: Description, Details, Acceptance criteria, Links.
   - Acceptance criteria use **exactly** this line format: `- **AC-XXX-NN.n** · <type> — Given …, when …, then ….` with `<type>` one of `unit`, `property`, `integration`, `db`, `e2e`, `a11y`, `eval`.
   - New NFR rows in `SRS.md` §4 use the format `| NFR-AREA-NN | Requirement | Target | How measured |`.
   - New use cases continue at UC-17, with a row in the `UseCase.md` table including the E2E spec name.
   - Update `SRS.md` §3.1 (counts) and §3.2 (PRD coverage). Change `PRD.md` only if the product scope changed; then raise its version to v0.4 with a short "What changed" line.
   - Set the status line of every changed file to "(Stage 4, <date>)".
3. **Regenerate and check** (from the project root, one line at a time):
   ```
   node scripts/docs/gen-ac.mjs
   node scripts/docs/check-refs.mjs
   ```
   Both must end with "No problems". `gen-ac.mjs` rewrites `AC.md` from the module files; never edit `AC.md` by hand.

## 6. Phase 4 — Write `Project_Docs/UX-UI.md`

Status line: `**Status:** v0.1 (Stage 4 draft, <date>) · **Owner:** KEM (PO/PM)`. Sections:

### 6.1 Principles
Five to eight principles drawn from the documents, for example: the AI advises and a person decides; a reason, rule and evidence beside every result; the colour of a band is never the only signal; one obvious next action per screen; dense but legible review screens for long sessions; nothing is hidden only in the UI, since the server enforces every permission.

### 6.2 Design system
- **Tokens:** colours (hex) with their **measured contrast ratios** (text ≥ 4.5:1, large text and UI parts ≥ 3:1; compute them, do not guess); typography scale; spacing scale; radii; elevation; breakpoints (375, 768, 1280, 1440 px); motion tokens (below).
- **Motion:** animation only where it explains a change of state, never for decoration. Specify:
  - *Tokens:* durations (for example 100–150 ms for hover, focus and press; 200–250 ms for dialogs, drawers and panels; ≤ 400 ms for anything) and one or two easing curves, named and reused.
  - *Where it is used, each with trigger, property, duration and easing:* scoring progress (waiting → running → done/failed per check, FR-SCORE-13); evidence highlight on the artwork when a finding is selected, and scroll-into-view of its region; dialog and drawer open and close; toasts after submit, approve, reject, release and copy-link; new-notification badge; skeletons while loading; row change in the review queue after a decision.
  - *Limits:* animate only `transform` and `opacity` (NFR-PERF-06); nothing flashes more than 3 times per second (WCAG 2.3.1); no motion that delays a decision on the review screen; no auto-playing or looping animation except progress indicators.
  - *Reduced motion:* under `prefers-reduced-motion: reduce`, replace movement with an instant change or a short fade, and keep every state change announced in text (and to screen readers through a live region where it matters, for example scoring finished).
- **Semantic colours and labels** for: bands PASS, REVIEW, FAIL, N/A (each = colour + icon + text); version statuses (all 8 in SRS §1.5, plus the *Superseded* label, ADR-043); run states (waiting, running, done, failed, N/A); campaign statuses; flags (escalated, manual check, suspected injection, reused result).
- **Component inventory:** for each component, its purpose, props (typed with names from the fixture schemas), states, accessibility notes and the screens that use it. Required ones include: band badge, score display (final score, model score and the gates that changed it), finding card (rule code, quoted rule, verified flag, evidence text, page and region, uncertainty), artwork viewer with evidence highlights and a text list of the same regions (PDF through pdf.js, loaded only when a PDF opens), manual-check checklist, decision dialog (approve, override with reason and evidence, reject, escalate, confirm N/A, resolve escalation), scoring-progress panel, release-gate checklist, history timeline, version list row, comparison view, copyable link field, notification bell, error banner showing `requestId`, data notice.
- **Rule:** components receive data only through props. Pages get data through the data-access layer (§6.6). No component contains business data, ids, names or numbers; every user-visible text comes from the copy deck (§6.5).

### 6.3 Navigation and information architecture
Site map; navigation per role (Maker, Checker, Admin, Org admin, and a person with several roles); routes; what each role sees on the same screen (SRS §2.2). Show disabled actions with their reason rather than hiding them where the user would otherwise not understand why something is missing (for example "You prepared this version").

### 6.4 Screens
One block per screen, in this exact form (the heading format is checked by `check-refs.mjs`):

```
### SCR-NN <Screen name>
- **Route:** /…
- **Roles:** who can open it; what differs by role
- **Use cases:** UC-…   · **FRs:** FR-…   · **Acceptance criteria shown here:** AC-…
- **Purpose:** one sentence
- **Wireframe:** a low-fidelity ASCII layout for desktop, plus a note for narrow screens
- **Data:** data-access functions called; fixture records that show each state
- **Components:** from §6.2
- **Actions:** control → request → result; when disabled and the reason shown
- **States:** loading · empty · each relevant error code with its message · not found / forbidden · domain states (for example scoring in progress, scoring failed, superseded, escalated, campaign locked, quota reached)
- **Keyboard and screen reader:** tab order, shortcuts, focus after actions, text alternatives
```

**Starting list** (merge, split or add screens if better, but every UC-01 … UC-16 must be covered and every screen must name at least one UC):

| Screen | Main UCs |
|---|---|
| Sign in · Accept invitation (set password) · Reset password from a link | UC-11 |
| Home: my campaigns, my work, notification bell; "Create campaign" dialog for org admins | UC-11, UC-13 |
| Campaign overview (assets, latest version, progress counts) | UC-01, UC-11 |
| Campaign settings: details and status · Members and invitations (copyable link) · Rule packs per channel · Allowed marks | UC-10, UC-11, UC-15 |
| Asset page (version list, Superseded label, "New version" only when allowed) | UC-01, UC-05, UC-08 |
| Upload a new version (data notice before choosing a file, hashing and upload progress) | UC-01 |
| Draft editor: submission record, claim register, Submit, Discard | UC-01 |
| Version page: scoring progress, results with reasons and evidence, Retry, link to history | UC-02, UC-03, UC-14 |
| Comparison with the previous version | UC-05 |
| Review queue | UC-04, UC-12 |
| Review screen (all decisions, manual-check checklist, confirm N/A) | UC-04, UC-05, UC-06, UC-12 |
| Escalation list (Admin) | UC-06 |
| Release list (gate preview, superseded versions, reject an approved version) | UC-07, UC-08, UC-09 |
| Release detail: manifest and export | UC-07 |
| Version history · Campaign activity | UC-13 |
| Notifications | UC-05, UC-06, UC-07 |
| Guidelines (upload, extraction status) · Rule review (PDF page beside each rule) · Rule packs (publish, revoke) | UC-10, UC-15 |
| Override-rate view | UC-16 |
| AI usage status | UC-14 |
| Users and password-reset links (org admin) | UC-11 |
| Not found · Forbidden · Error (with `requestId`) | UC-12 |

**Behaviour that must appear exactly as specified** (check against the module files): the data notice text in FR-ASSET-01; progress refresh at 2, 4, 8, then 15 s (FR-SCORE-13); both scores and the gates that changed them (FR-SCORE-06); quotes, captions and claims rendered as text, never HTML (FR-REVIEW-02); approve blocked until N/A is confirmed, manual checks are ticked and no escalation is open (FR-REVIEW-03, 06); the version id, loaded status and idempotency key sent with every decision, and the reload on `STALE_VERSION` (FR-REVIEW-08); disabled actions for the preparer and the approver (SRS §2.3); release gates listed in plain words (FR-REL-03); the invitation link shown to copy (FR-AUTH-02); denied rows only for Admins and org admins (FR-HIST-02); times in Singapore time with "SGT" shown (FR-HIST-02); review and comparison screens ≥ 1280 px, others usable down to 375 px (NFR-COMP-02).

When the screens are written, add the screen ids to the **Links** line of each related FR in `Modules/*.md` (for example `· Screen: SCR-12, SCR-13`).

### 6.5 Copy deck
Tables of every user-visible text that is not data: each API error code in SRS §1.5 → a plain message that says what to do next (no internal detail); each run error code → message; status and band labels; empty states; confirmation texts for irreversible actions (submit, approve, reject, release, revoke a pack); notification texts for each event in FR-NOTIF-01; email subjects for FR-NOTIF-02.

### 6.6 Data-access layer
A table of the functions the screens call: name, input, output (fixture schema type), the fixture file it reads in the prototype, and the API route it will call later where `Architecture.md` names one. Components never import fixtures; pages call these functions.

### 6.7 Flows
One flow per use case (Mermaid `flowchart`), using screen ids, including the alternative paths in `UseCase.md`.

### 6.8 Traceability
A table: screen → UCs → FRs; and the reverse check: every UC has at least one screen.

## 7. Phase 5 — Mock data in `fixtures/`

Mock data describes what the **API returns to the UI** (camelCase JSON), derived from the entities and views in `Data.md`. In Stage 5 the schemas move to `packages/contracts/`.

**Layout:**

```
fixtures/
  README.md            how to validate; index of scenarios (UC → records)
  package.json         private; devDependencies only: zod, tsx, typescript (free, open source); npm, not pnpm, in Stage 4
  tsconfig.json        strict
  schemas/*.ts         one Zod schema per API shape; a comment names the Data.md table or view it comes from
  data/*.json          one consistent fictional world (campaigns, users, assets, versions, runs, results, findings, decisions, releases, history, notifications, rules, packs, marks, AI usage)
  data-access.ts       TypeScript interface of the data-access functions in UX-UI.md §6.6 (types only, inferred from the schemas)
  validate.ts          schema, reference and invariant checks; exits non-zero on any failure
```

**Data rules:** fictional people from `UseCase.md` with `@example.com` emails; readable ids as in SRS §1.5 (`AS-101 v3`, `CLM-…`, `RUN-…`, `APR-…`, `DEC-…`, `REL-…`); timestamps ISO 8601 in UTC; Nera Finance rule codes and their standard text from `Sample_Brand_Nera_Finance_Guidlines_and_Compliance.pdf` (it is the client's fictional sample brand); MAS FSG-03 passages from `Guidelines on Standards of Conduct for Digital Advertising Activities.pdf`; asset names from `File checks/`; file URLs are placeholders, never real uploads.

**Coverage** (list where each is shown in `fixtures/README.md`): every version status and the Superseded case; PASS, REVIEW, FAIL and N/A; each score gate G1–G7 at least once; a FAIL with a verified quote; a manual-check finding; a suspected-injection finding; a reused result; scoring in progress with mixed run states; a failed round followed by a Retry round; each release gate 1–7 failing in a blocked attempt; a successful release with manifest and export; an escalation open and one resolved; an override with evidence; a denied self-approval (WF-01); campaigns active, locked and archived; an expired allowed mark; a published and a revoked rule pack; a day with the AI quota reached; every notification event; enough rows to show a scrolling queue and history.

**`validate.ts` must check:**
- every record parses with its schema;
- every id reference points to an existing record;
- a band matches its final score range, and N/A has no score;
- a FAIL has at least one verified blocking finding;
- the overall result equals the lowest non-N/A band (using effective bands after overrides);
- no decision is made by the version's preparer; no release is made by the preparer or the approving Checker;
- an approval exists only when no effective FAIL remains, every N/A is confirmed and every manual check is ticked;
- at most one version per asset is in `draft`, `scoring` or `in_review`; version numbers are unique and consecutive per asset;
- a released version is the latest version, discarded ones aside, and its manifest hash equals the version hash;
- every email ends with `@example.com`.

**Commands** (all must pass with 0 errors). Use `npm`, run each line on its own (the shell may be Windows PowerShell 5.1, which has no `&&`), and install nothing globally; pnpm arrives with the Stage 5 monorepo:
```
cd fixtures
npm install
npx tsc --noEmit
npx tsx validate.ts
cd ..
```

## 8. Phase 6 — Gate check → **STOP B**

From the project root, run each line on its own and paste the results into your report:

```
node scripts/docs/gen-ac.mjs
node scripts/docs/check-refs.mjs
cd fixtures
npx tsc --noEmit
npx tsx validate.ts
cd ..
```

**Stage 4 exit gate** (from the process document), each with its evidence:

- [ ] Every screen is linked to at least one use case, and every use case has a screen (`check-refs.mjs` passes).
- [ ] The mock data passes the schema check (`validate.ts` passes).
- [ ] No component contains hard-coded data: each component in §6.2 takes props only, and every page lists its data-access functions.
- [ ] The existing documents are updated with your "Add now" decisions, each recorded as a Proposed ADR, and `AC.md` is regenerated.
- [ ] Motion is specified as in §6.2, with a reduced-motion alternative for every animation.
- [ ] Contrast ratios in §6.2 are measured and meet NFR-A11Y-02.

**STOP B — report to KEM in Vietnamese:** what changed (files, with counts: screens, components, fixture records, new FRs/ACs/ADRs); **every decision you took on your own** (each Proposed ADR and each "Add now" proposal, one line each, so KEM can confirm or reverse them; on KEM's confirmation, change their status to "Accepted (KEM, Stage 4)"); the "Later" and "Reject" proposals in short; problems found in the existing documents; the command results; anything you could not do or verify; open points that need KEM. Then wait. KEM decides whether Stage 4 passes.
