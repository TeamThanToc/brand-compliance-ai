# Stage 4 — Product Proposals, Decisions and Document Findings

**Status:** Stage 4 Phase 2 output · **Date:** 2026-12-07 · **Author:** Stage 4 Agent (Antigravity)
**Inputs:** `Member_Docs/antigravity/Stage4_Research.md`, `Project_Docs/PRD.md` v0.3, `Project_Docs/SRS.md` v0.2, `Project_Docs/Architecture.md` v0.2, `Project_Docs/PO-PM_ADR.md` (ADR-001 … 044).

> **Decision rule:** Per KEM's Stage 4 brief, proposals marked **Add now** (effort S or M, zero conflict with PRD §3.2 non-goals, zero paid services, zero Worker CPU/free-tier risk, zero changes to Accepted ADRs) and the recommended options in Section B are applied now as **Proposed** ADRs (`ADR-045` … `ADR-053`) for KEM to confirm or reverse at STOP B. Items marked **Later** or **Reject**, and document inconsistencies in Section C, are left untouched for KEM.

---

## A. Product Proposals (Ranked by Demo Value)

| ID | Proposal | Evidence (competitors, links) | User value | Affects (new or changed FR / NFR / UC / ADR) | Effort (S/M/L) | Risk to free tiers, Worker CPU or schedule | Conflicts with a PRD non-goal? | Recommendation (Add now / Later / Reject) |
|---|---|---|---|---|---|---|---|---|
| **PROP-01** | **Synchronized zoom, pan, page lock, and opacity overlay toggle in Version Comparison** | Ziflow Compare Mode (`https://help.ziflow.com`), PageProof Smart Compare (`https://pageproof.com/resources/smart-compare`), Filestage | Lets Checkers verify disclosure and layout fixes across multi-page PDFs side by side or overlaid without manual scroll drift (UC-05) | `FR-ASSET-07` (`AC-ASSET-07.3`), `ADR-049`, `UX-UI.md` (`SCR-11`) | S | None (100% browser-side rendering; 0 Worker CPU or API calls) | No | **Add now** |
| **PROP-02** | **Bidirectional finding-to-artwork linking and keyboard shortcuts with `?` cheat sheet on Review screen** | PageProof `?` shortcuts (`https://pageproof.com`), Ziflow shortcuts (`https://help.ziflow.com`), Red Marker inline highlights (`https://redmarker.ai`) | Speeds long compliance review sessions and makes mouse-free navigation (`NFR-A11Y-02`) practical via `J`/`K`, `[`/`]`, `+`/`-`/`0`, and `?` (UC-04) | New `FR-REVIEW-10` (`AC-REVIEW-10.1`, `AC-REVIEW-10.2`), `SRS.md` §3.1–3.2, `ADR-050`, `UX-UI.md` (`SCR-13`) | S | None (client-side focus/scroll only; shortcuts never trigger irreversible actions) | No | **Add now** |
| **PROP-03** | **Sticky approval-readiness summary bar on Review screen** | PageProof locked checklist (`https://pageproof.com`), Ziflow checklist progress bar (`https://help.ziflow.com`), Red Oak | Prevents wasted Approve attempts by showing remaining blockers (standing FAIL, unconfirmed N/A, unticked manual checks, open escalation) with one-click jump links | `FR-REVIEW-02` (`AC-REVIEW-02.4`), `ADR-051`, `UX-UI.md` (`SCR-13`) | S | None (pure client state derived from loaded version) | No | **Add now** |
| **PROP-04** | **Motion safety and assistive live-region status announcements NFR** | Frontify WCAG 2.2 AA (`https://www.frontify.com/en/accessibility-statement/`), PageProof WCAG 2.2 AA (`https://pageproof.com/blog/pageproofs-accessibility-journey-towards-wcag-2-2-aa/`) | Protects vestibular/photosensitive users (`prefers-reduced-motion: reduce`, ≤ 3 flashes/s) and ensures screen readers hear async scoring transitions and error banners | New `NFR-A11Y-04` in `SRS.md` §4.6, `ADR-052`, `UX-UI.md` §6.2 | S | None (CSS media query + ARIA live regions) | No | **Add now** |
| **PROP-05** | **Browser print-ready audit summary view on Version History** | Filestage PDF review report (`https://filestage.io`), Ziflow Proof Report (`https://help.ziflow.com`), Red Oak audit packets (`https://www.redoak.com`) | Gives auditors and compliance leads a clean printable/Save-as-PDF audit record for any version (including rejected or blocked versions) respecting denied-row visibility | `FR-HIST-02` (`AC-HIST-02.3`), `ADR-053`, `UX-UI.md` (`SCR-17`) | S | None (browser `@media print` stylesheet; 0 Worker CPU or R2 storage) | No | **Add now** |
| **PROP-06** | **Multi-stage sequential review routing (e.g., Brand → Legal → Final Checker)** | Ziflow stages, Filestage reviewer groups, Red Oak tiered routing | Mirrors multi-department sign-off chains in large banks | `Architecture.md` §5, `Data.md`, `ADR-030`, `ADR-031` | L | High schedule risk; changes Accepted state machine and ADRs | No | **Later** |
| **PROP-07** | **Reviewer pin annotations and threaded markup comments on artwork** | Ziflow, Filestage, PageProof, Red Oak | Lets Checkers pin feedback directly onto artwork coordinates for Makers | New DB tables, API endpoints, extra Neon CU and Worker requests | L | High schedule and Neon compute risk for a 7-person demo | No | **Later** |
| **PROP-08** | **AI-suggested compliant copy rewrites and disclosure snippet library** | SaifrReview (`https://saifr.ai`), Red Marker (`https://redmarker.ai`), Red Oak disclosure library | Helps Makers fix non-compliant claims and missing disclosures faster | New Gemini prompts, disclosure library table | M | Increases Gemini free-tier RPD/token consumption and introduces generated-copy liability | No | **Later** |
| **PROP-09** | **Live website / landing-page URL crawling and post-publication monitoring** | Ziflow Live Site Review (`https://ziflow.com`), Red Marker live monitoring (`https://redmarker.ai`) | Automatically verifies landing-page terms and dates | `PRD.md` §3.2, `Cybersecurity.md` T13 | L | High SSRF surface, Worker CPU/egress limits | **Yes** (PRD §3.2 explicitly forbids fetching or crawling landing pages/URLs) | **Reject** |
| **PROP-10** | **In-platform artwork/template editing or automatic approval of high-confidence PASS assets** | Frontify/Bynder locked templates, Red Oak low-risk auto-pathways | Reduces round-trips for minor text fixes or low-risk passes | `PRD.md` §3.2, `ADR-030` | L | Violates human accountability promise and Workers Free limits | **Yes** (PRD §3.2 explicitly forbids editing artwork and automatic approval) | **Reject** |

---

## B. Mandatory Stage 4 Decisions

### B1. UI Component Library (`ADR-045`)

**Context:** React + Vite + TypeScript SPA (`Architecture.md` §4), hosted from one Cloudflare Worker. Must meet WCAG 2.2 AA (`NFR-A11Y-01..03`), support dense tables/forms, expose design tokens cleanly, keep initial JS bundle small (`NFR-PERF-06`: LCP ≤ 2.5 s), stay free/permissive, and match strict CSP without inline scripts (`NFR-SEC-04`).

| Option | WCAG 2.2 AA & Dense UI | Token Theming & CSP | Bundle Size (gzipped) | Licence & Agent Fluency | Verdict |
|---|---|---|---|---|---|
| **1. Tailwind CSS v4 + Radix UI Primitives (`shadcn/ui` source-owned pattern)** | Radix primitives provide battle-tested WAI-ARIA focus traps, keyboard navigation, and screen-reader roles; full control of markup inside `apps/web/src/components/ui/` | Native CSS custom properties (`@theme`); zero runtime CSS-in-JS, ideal for strict `NFR-SEC-04` CSP | **~25–45 KB** (tree-shaken + only copied primitives) | MIT; highest fluency across Claude Code, Codex, and Antigravity | **Recommended** |
| 2. React Aria Components (Adobe) | Gold-standard WCAG 2.2 pointer/focus/internationalisation behaviour | Unstyled + CSS vars / Tailwind; strict CSP compatible | ~35–60 KB | Apache-2.0; steeper state/slot API increases agent boilerplate errors | Rejected |
| 3. Mantine or Material UI (MUI) | Good default ARIA, though custom table/viewer overrides can clash with internal focus/styles | Emotion / CSS-in-JS (MUI) or CSS modules (Mantine); heavier theming override surface | **~80–180 KB+** | MIT; heavier bundle against `NFR-PERF-06` and unnecessary runtime overhead | Rejected |

**Recommendation:** Choose **Tailwind CSS v4 + Radix UI primitives (`shadcn/ui` source-owned pattern)** (`ADR-045`).

### B2. Supporting Libraries (`ADR-046`)

**Context:** We need dense sortable/filterable tables (Review Queue, Campaign Overview, Release List, History, Rule Review, Override Rate), crisp 24 px icons (`NF-VI-10`), form validation aligned with `packages/contracts` Zod schemas, lazy-loaded PDF viewing (`NFR-PERF-06`, `NFR-SEC-05`), and the Override-Rate / AI Usage views.

| Need | Option Chosen (Recommended) | Rejected Alternatives | Why |
|---|---|---|---|
| **Data tables** | **`@tanstack/react-table`** (MIT, ~12 KB gzipped) | AG Grid (heavy/commercial features); hand-rolled sort/filter/column-state helpers | Headless logic keeps full semantic `<table>` / `scope` / `aria-sort` control for WCAG 2.2 AA (`NFR-A11Y-01`) with negligible bundle impact |
| **Icons** | **`lucide-react`** (ISC, tree-shakeable SVG on 24 px grid) | Heroicons (smaller compliance/audit set); FontAwesome (heavier/freemium split) | Consistent 24 px stroke grid (`NF-VI-10`), distinct semantic shapes for colour-blind safety, tree-shakes per imported icon |
| **Form validation** | **`react-hook-form` + `@hookform/resolvers/zod`** (MIT, ~12 KB gzipped) | Formik (stale maintenance); manual field error state | Reuses the exact Zod schemas from `fixtures/schemas/` (and Stage 5 `packages/contracts/`), keeping client validation aligned with API edge validation |
| **Charts (Override-Rate & AI Usage)** | **No charting library** — accessible semantic HTML tables + CSS width percentage bars (`tabular-nums`) | Recharts / Chart.js / ECharts (45–70 KB+ gzipped, SVG/Canvas screen-reader friction) | `FR-REVIEW-09` and `FR-OPS-03` explicitly centre on tabular breakdowns by check/prompt/pack and 7-day tables; CSS bars + native tables achieve 100% WCAG 2.2 AA compliance at 0 KB extra JS |
| **PDF rendering** | **Lazy-loaded `pdfjs-dist`** (Apache-2.0, `isEvalSupported: false`, sandboxed) | Embedded `<iframe src="...pdf">` (fails `NFR-SEC-05` & `NFR-COMP-01` consistency) | Satisfies `NFR-PERF-06` (loaded only when a PDF opens) and `Cybersecurity.md` T8 (`isEvalSupported: false`, same library used in browser for page count & guideline text extraction) |

**Recommendation:** Adopt this exact minimal supporting set (`ADR-046`).

### B3. Visual Direction (`ADR-047`)

**Context:** Compliance Checkers and Admins spend long sessions comparing artwork against Vietnamese/English regulatory rules, small-print disclosures, and SHA-256 audit manifests (`PRD.md` §7, `NFR-A11Y-02`).

| Option | Trade-offs | Verdict |
|---|---|---|
| **1. Calm High-Density Light Workspace ("Clinical Compliance")** | Pure white surfaces (`#FFFFFF`), soft slate canvas (`#F8FAFC`), neutral artwork matte (`#E2E8F0`), deep slate ink (`#0F172A`), restrained deep-teal action accent (`#0F766E`), high-contrast semantic band tokens (colour + Lucide icon + text), `tabular-nums`, 36–40 px table row density. Light mode only for the demo (halves token/QA matrix while guaranteeing ≥ 4.5:1 contrast) | **Recommended** |
| 2. Dark-mode proofing studio | Common for video/photo grading, but causes halation/eye fatigue when reading dense Vietnamese/English legal text and small-print tables, and doubles WCAG contrast QA effort | Rejected |
| 3. Nera Finance brand-styled chrome (`#008E83` + Lime `#A9E74A`) | Brand lime fails text contrast on white and visually competes with Nera artwork under audit on the neutral matte | Rejected |

**Recommendation:** Choose **Calm High-Density Light Workspace** (`ADR-047`).

### B4. Fonts (`ADR-048`)

**Context:** Must use a free/open licence, render Vietnamese stacked diacritics cleanly in UTF-8 NFC (`NFR-COMP-03`), support crisp `tabular-nums` for scores/hashes/timestamps, and avoid third-party CDN leaks or strict CSP violations (`NFR-SEC-04`).

| Option | Trade-offs | Verdict |
|---|---|---|
| **1. Self-hosted `Inter` (OFL) + `JetBrains Mono` (OFL) bundled in Worker static assets** | Complete Vietnamese Unicode glyph coverage (NFC stacked diacritics), native `tnum` tabular numerals, monospace readability for SHA-256 hashes, rule codes (`NF-LG-09`), and readable IDs (`AS-101 v3`, `APR-013`, `REL-021`); zero external network requests (`font-src 'self'`); `font-display: swap` with system fallbacks | **Recommended** |
| 2. System font stack only (`system-ui`, `Segoe UI`, `Roboto`) | Zero bundle bytes, but inconsistent line heights, Vietnamese diacritic clipping at 12 px dense table sizes, and variable `tabular-nums` support across Windows/macOS/Linux | Rejected |
| 3. Google Fonts CDN | Adds external network latency (`NFR-PERF-06`), requires loosening strict `font-src` CSP (`NFR-SEC-04`), and leaks referrer/IP metadata | Rejected |

**Recommendation:** Choose **Self-hosted `Inter` + `JetBrains Mono` (OFL)** (`ADR-048`).

---

## C. Problems Found in Existing Documents (Untouched — For KEM at STOP B)

Per Rule 4 ("list it in your STOP B report; do not fix it silently"), the following gaps/inconsistencies in Stage 2/3 documents are documented here without modifying Stage 2 files or rewriting Accepted ADRs:

| # | File & Location | What is wrong / inconsistent | Suggested fix (for KEM to approve) |
|---|---|---|---|
| 1 | `Project_Docs/Data.md` §3.4 (`check_result`, line 71) | `FR-SCORE-12` (`P-20`) states a reused result is stored as a new result row marked `reused` and pointing to the original, but `check_result` columns omit `reused` and `reused_from_result_id` | Add `reused` (bool, default false) and `reused_from_result_id` (nullable FK → `check_result.id`) to `Data.md` §3.4 before Stage 5 migrations |
| 2 | `Project_Docs/Data.md` §3.1 (`invitation`, line 45) | `FR-AUTH-02` (`AC-AUTH-02.2`) stores email delivery status (`email_status`) and `FR-AUTH-03` references revoked invitations, neither of which appears in `invitation` columns | Add `email_status` (`pending`/`sent`/`failed`) and `revoked_at` (nullable timestamptz) to `invitation` in `Data.md` §3.1 |
| 3 | `Project_Docs/Data.md` §3.2 (`guideline`, line 52) | `FR-RULE-01` (`AC-RULE-01.1`) states extracted page texts are stored with the guideline, but `guideline` lists only `r2_key` and `sha256` | Add `page_texts_r2_key` (or `page_texts` jsonb) to `guideline` in `Data.md` §3.2 |
| 4 | `Project_Docs/Data.md` §3.1–3.5 & §7 (line 137) | §7 states "original file names are kept in columns", yet `original_filename` / `file_name` is omitted from `asset_version`, `claim`, `decision`, `allowed_mark`, and `guideline` column lists | Add `file_name` column to those 5 tables in `Data.md` §3 |
| 5 | `Project_Docs/Data.md` §4 (line 99) | The SQL trigger description for `decision(kind='approve')` enforces standing FAIL and `confirm_na`, but omits `P-02` (all `manual_check` findings ticked) and `P-03` (`escalated = false`) required by `FR-REVIEW-03` | Expand the trigger specification in `Data.md` §4 to include `escalated = false` and `manual_check` checklist verification |
| 6 | `Project_Docs/SRS.md` §4 (line 253) | Text states "NFR rows are copied into `AC.md` §2", whereas `scripts/docs/gen-ac.mjs` places NFR rows in `AC.md` §4 (`§2` is Acceptance criteria) | Update `SRS.md` §4 line 253 from `AC.md §2` to `AC.md §4` |
| 7 | `Project_Docs/Modules/Asset_Versioning.md` (`FR-ASSET-06`, line 108) & `Access_and_Rules.md` (`FR-ROLE-03`, line 106) | State non-members receive `NOT_FOUND` without explicitly repeating the `SRS.md` §2.2 rule that `org_admin` can view any campaign without a `campaign_member` row | Clarify "`NOT_FOUND` unless the user is a campaign member or `org_admin`" in `FR-ASSET-06` and `FR-ROLE-03` |
| 8 | `Project_Docs/Modules/Asset_Versioning.md` (`FR-ASSET-01`, line 16) vs `Architecture.md` §11 | PDF page count (`TOO_MANY_PAGES`) is measured in the browser via `pdf.js` due to the 10 ms Worker CPU cap; `FR-ASSET-01` does not state how a crafted API call bypassing the UI is bounded before scoring | Document in Stage 5 whether the scoring queue consumer checks PDF page count via Gemini Files metadata or trusts the upload payload bounded by the 20 MB limit |
