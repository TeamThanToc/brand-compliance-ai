# UX/UI Specification — Brand Compliance AI

**Status:** v0.1 (Stage 4 draft, 2026-12-07) · **Owner:** KEM (PO/PM)
**Inputs:** `PRD.md` v0.3, `SRS.md` v0.3, `Modules/*.md`, `UseCase.md` v0.1, `Data.md` v0.2, `Architecture.md` v0.2, `Cybersecurity.md` v0.2, `PO-PM_ADR.md` (ADR-001 … 054).
**Stack (accepted at Stage 4 STOP B):** Tailwind CSS v4 + Radix UI (`shadcn/ui`) (`ADR-045`), `@tanstack/react-table` + `lucide-react` + `react-hook-form` / `@hookform/resolvers/zod` + lazy `pdfjs-dist` (`ADR-046`), Calm High-Density Light Workspace (`ADR-047`) restyled as an enterprise forest-green workspace on warm paper (`ADR-061`), self-hosted `Outfit` + `JetBrains Mono` (`ADR-048`, font changed by `ADR-061`).

---

## 6.1 Principles

1. **AI advises; a person always decides.** No automatic approval or release exists. Every score carries the raw model score beside the final gated score, the uncertainty level, and the exact gates (`G1`–`G7`) that adjusted it.
2. **Reason, rule, and evidence beside the artwork.** Every finding shows a one-sentence reason, the rule code, the verified verbatim rule quote, and a clickable evidence location on the artwork paired with a text region list.
3. **Colour is never the sole signal.** Every band (`PASS`, `REVIEW`, `FAIL`, `N/A`), version status, run state, and flag combines colour, a distinct icon, and an explicit text label (`NFR-A11Y-02`, `NF-VI-10`).
4. **One obvious next action per screen.** Primary actions stand out clearly; destructive or irreversible actions (Submit, Discard, Approve, Reject, Release, Revoke Pack) require explicit confirmation stating their consequence.
5. **Dense, calm legibility for long sessions.** High-contrast neutral light surfaces isolate the client artwork on a matte frame; tabular numerals align scores, hashes, and Singapore timestamps (`SGT`).
6. **Explain restrictions rather than hiding context.** When separation of duties or a missing prerequisite blocks an action (such as "You prepared this version" or "Approve blocked while escalated"), keep the disabled control or status banner visible with its plain-language reason.
7. **Server-enforced, text-safe, and data-decoupled.** Permissions derive from `packages/domain` (`SRS.md` §2.2); model outputs, captions, and claims render strictly as plain text (never HTML); PDFs render in a sandboxed `pdfjs-dist` frame (`isEvalSupported: false`); UI components receive data purely via props and never hard-code business data or user-facing strings.

---

## 6.2 Design System

### 6.2.1 Colour Tokens and Measured WCAG 2.2 Contrast Ratios

All contrast ratios below were computed against exact WCAG 2.2 relative luminance ($L$). Targets: normal text ≥ **4.5:1**, large text (≥ 18 pt or 14 pt bold) and interactive borders/focus rings ≥ **3.0:1** (`NFR-A11Y-02`).

| Token | Hex | Role | Measured contrast (Foreground / Background) | WCAG 2.2 Check |
|---|---|---|---|---|
| `--bg-surface` | `#FFFDF8` | Cards, tables, dialogs, sidebars ("paper") | Base surface | — |
| `--bg-canvas` | `#F4F1E8` | Page canvas behind cards ("bone") | Base canvas | — |
| `--bg-subtle` | `#ECE8DC` | Table headers, secondary chips, `N/A` fill | Subtle surface | — |
| `--bg-matte` | `#E4E1D7` | Neutral artwork/PDF viewport surround | Viewport matte | — |
| `--text-primary` | `#113122` | Headings, body copy, table cell primary values (forest ink) | **13.90:1** on `#FFFDF8` · **12.51:1** on `#F4F1E8` · **10.80:1** on `#E4E1D7` | AAA |
| `--text-secondary` | `#33463B` | Labels, metadata, `N/A` text, prose explanations | **9.93:1** on `#FFFDF8` · **8.94:1** on `#F4F1E8` · **8.24:1** on `#ECE8DC` | AAA |
| `--text-muted` | `#4D5C52` | Helper text, timestamps, secondary columns | **6.96:1** on `#FFFDF8` · **6.26:1** on `#F4F1E8` · **5.78:1** on `#ECE8DC` | AA |
| `--text-subtle` | `#5C6A60` | Disabled-reason captions on paper/canvas | **5.60:1** on `#FFFDF8` · **5.05:1** on `#F4F1E8` · **4.65:1** on `#ECE8DC` | AA |
| `--border-subtle` | `#E0DBCD` | Decorative hairline card/table dividers only | **1.36:1** on `#FFFDF8` (non-interactive) | Decorative |
| `--border-control` | `#7A857C` | Input outlines, checkboxes, radio borders | **3.77:1** on `#FFFDF8` · **3.40:1** on `#F4F1E8` | AA UI (≥ 3:1) |
| `--focus-ring` | `#1D6443` | 2 px solid keyboard focus ring + 2 px offset | **6.99:1** on `#FFFDF8` · **6.29:1** on `#F4F1E8` | AA UI (≥ 3:1) |
| `--brand-primary` | `#113122` | Primary buttons (solid forest), active nav underline, step numbers | `#FFFDF8` text **13.90:1** | AAA |
| `--brand-primary-hover` | `#1C4A34` | Primary button hover | `#FFFDF8` text **9.94:1** | AAA |
| `--brand-subtle` | `#E4EEE5` | Active nav tint, info callout background | `#1C4A34` text **8.50:1** · `#113122` text **11.88:1** | AAA |
| `--link` | `#1D6443` | Text links (underlined on hover and in prose) | **6.99:1** on `#FFFDF8` · **6.29:1** on `#F4F1E8` | AA |
| `--accent-eyebrow` | `#8D4216` | Uppercase section labels ("eyebrows") and large step numerals | **7.07:1** on `#FFFDF8` · **6.36:1** on `#F4F1E8` | AAA |
| `--hero-bg` / `--hero-text` / `--hero-accent` | `#0F2A1D` / `#F4F1E8` / `#E5B060` | Dark forest panels (sign-in, page heroes) with a warm accent word | `#F4F1E8` on `#0F2A1D` **13.58:1** · `#E5B060` on `#0F2A1D` **7.82:1** | AAA |
| `--pass-bg` / `--pass-text` / `--pass-border` / `--pass-solid` | `#ECFDF5` / `#065F46` / `#047857` / `#047857` | `PASS`, `Approved`, `Released`, passing gate | `#065F46` on `#ECFDF5` **7.29:1** · `#065F46` on `#FFFDF8` **7.56:1** · `#047857` border **5.39:1** · `#FFFDF8` on `#047857` **5.39:1** | AA / AAA |
| `--review-bg` / `--review-text` / `--review-border` / `--review-solid` | `#FFFBEB` / `#92400E` / `#B45309` / `#B45309` | `REVIEW`, `Superseded`, `Locked`, manual check | `#92400E` on `#FFFBEB` **6.84:1** · `#92400E` on `#FFFDF8` **6.97:1** · `#B45309` border **4.94:1** (`3.84:1` on matte) · `#FFFDF8` on `#B45309` **4.94:1** | AA |
| `--fail-bg` / `--fail-text` / `--fail-border` / `--fail-solid` / `--fail-solid-hover` | `#FEF2F2` / `#991B1B` / `#B91C1C` / `#B91C1C` / `#991B1B` | `FAIL`, `Rejected`, `Blocked`, destructive actions | `#991B1B` on `#FEF2F2` **7.60:1** · `#991B1B` on `#FFFDF8` **8.17:1** · `#B91C1C` border **6.36:1** (`4.95:1` on matte) · `#FFFDF8` on `#B91C1C` **6.36:1** (`8.17:1` hover) | AA / AAA |
| `--na-bg` / `--na-text` / `--na-border` | `#ECE8DC` / `#33463B` / `#7A857C` | `N/A`, `Draft`, `Discarded`, `Archived` | `#33463B` on `#ECE8DC` **8.24:1** · `#7A857C` border on `#FFFDF8` **3.77:1** | AAA |
| `--info-bg` / `--info-text` / `--info-border` | `#EFF6FF` / `#1E40AF` / `#1D4ED8` | `Scoring`, `In Review`, selected finding highlight | `#1E40AF` on `#EFF6FF` **8.01:1** · `#1E40AF` on `#FFFDF8` **8.58:1** · `#1D4ED8` border on `#FFFDF8` **6.59:1** | AAA |
| `--escalated-bg` / `--escalated-text` / `--escalated-border` | `#FAF5FF` / `#6B21A8` / `#7E22CE` | `Escalated`, `Suspected Injection` flag | `#6B21A8` on `#FAF5FF` **8.13:1** · `#6B21A8` on `#FFFDF8` **8.58:1** · `#7E22CE` border on `#FFFDF8` **6.87:1** | AAA |
| `--toast-bg` / `--toast-text` | `#113122` / `#F4F1E8` | Non-blocking confirmation toast | `#F4F1E8` on `#113122` **12.51:1** | AAA |

### 6.2.2 Typography, Spacing, Radii, Elevation, and Breakpoints

- **Font families (`ADR-048`, `ADR-061`):**
  - `--font-sans`: `'Outfit', 'Lexend', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`. Self-hosted OFL `Outfit` (Latin + Latin Extended) sets the English interface (`ADR-004`). `Outfit` has no Vietnamese stacked diacritics, so Vietnamese rule text and captions fall back glyph by glyph to self-hosted OFL `Lexend` (Vietnamese subset only), a geometric face of the same shape.
  - `--font-mono`: `'JetBrains Mono', ui-monospace, 'Cascadia Code', Consolas, monospace` (used for SHA-256 hashes, readable IDs `AS-101 v3`, `RUN-…`, `APR-…`, `REL-…`, `CLM-…`, rule codes `NF-LG-09`, and SGT timestamps).
- **Numeric rule:** `font-variant-numeric: tabular-nums` on all scores, table columns, counts, dates, and quotas.
- **Type scale:**

| Token | Size / Line height | Weight | Usage |
|---|---|---|---|
| `--text-display` | `30px` / `36px`, tracking `-0.02em` | `500` | Page title (`h1`) |
| `--text-h2` | `20px` / `28px`, tracking `-0.01em` | `500` | Section headings (`h2`), drawer/dialog titles |
| `--text-h3` | `16px` / `22px` | `500` | Card headers, check headings (`01`, `02`, `03`) |
| `--text-body` | `14px` / `21px` | `400` | Standard UI copy, Vietnamese/English rule text, captions |
| `--text-sm` | `13px` / `19px` | `400` / `500` | Dense table cells, checklist items, finding quotes |
| `--text-xs` | `12px` / `16px` | `500` | Badges, uppercase metadata labels, SGT timestamps, error `requestId` |
| `--text-eyebrow` | `12px` / `16px`, uppercase, tracking `0.06em` | `500` | Section label above a page or card title, in `--accent-eyebrow` |

Headings use medium weight (`500`) with tight tracking rather than bold; emphasis comes from size and the forest ink, not from weight.

- **Spacing scale (4 px base / 8 px grid):** `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`, `--space-10: 40px`. Dense table row height: `40px` (`36px` in compact queue/history mode).
- **Radii:** `--radius-sm: 6px` (badges and status stamps, focus outlines, artwork boxes), `--radius-md: 8px` (buttons, inputs), `--radius-lg: 16px` (cards, dialogs, viewer frame), `--radius-xl: 24px` (hero panels, sign-in card), `--radius-full: 9999px` (pills, step numbers, notification count).
- **Elevation:** Cards keep a 1 px `--border-subtle` ring plus `--shadow-card: 0 12px 32px -16px rgba(17, 49, 34, 0.16)`; `--shadow-sm: 0 1px 2px rgba(17, 49, 34, 0.06)` for sticky toolbars; `--shadow-md: 0 16px 40px -12px rgba(17, 49, 34, 0.24)` for Radix dialogs, popovers, and toasts.
- **Component shapes (`ADR-061`):** primary buttons are solid `--brand-primary` with `--bg-surface` text, `8px` radius, `500` weight; secondary buttons are paper with a `--border-control` outline. Band and status badges are "stamps": uppercase `12px` text, tint background, `1.5px` coloured border, `6px` radius, icon first. Neutral chips are pills on `--bg-subtle`. Step and gate numbers sit in solid forest circles. The top bar is paper on canvas with a hairline bottom border; the active nav item carries a 2 px forest underline.
- **Breakpoints (`NFR-COMP-02`):**
  - `375px` (mobile): single-column stack, collapsible nav drawer, horizontal scroll wrapper on dense tables (`SCR-01..10, 12, 14..20, 22..26`).
  - `768px` (tablet): 2-column summary grids, compact table view.
  - `1280px` (review desktop minimum): 2-pane split for `SCR-11` (Version Comparison), `SCR-13` (Review Screen), and `SCR-21` (Rule Review). Below `1280px`, those three screens show a non-blocking banner recommending ≥ 1280 px viewport while keeping stacked panels functional and readable (`NFR-A11Y-03` 200% zoom).
  - `1440px` (wide desktop): `max-width: 1440px` container, 60%/40% artwork-to-findings split on `SCR-13`.

### 6.2.3 Motion Specification (`NFR-A11Y-04`, `NFR-PERF-06`)

Animation is used **only** to clarify a state change, never for decoration.

- **Duration tokens:** `--dur-instant: 0ms`, `--dur-fast: 120ms` (hover, focus, press), `--dur-base: 200ms` (dialogs, drawers, panels, queue rows), `--dur-slow: 300ms` (evidence pulse, toast exit). Hard cap: **≤ 400 ms**.
- **Easing tokens:** `--ease-standard: cubic-bezier(0.2, 0, 0, 1)` (enter/state shift), `--ease-exit: cubic-bezier(0.4, 0, 1, 1)` (dismissal).
- **Strict limits:** Animate **only** `transform` and `opacity` (`NFR-PERF-06`); nothing flashes more than 3 times per second (WCAG 2.3.1); zero animation delays a decision button on `SCR-13`; no auto-playing or looping animations except indeterminate/active scoring progress indicators.

| Interaction | Trigger | Animated property | Duration & easing | `prefers-reduced-motion: reduce` & Screen Reader behaviour |
|---|---|---|---|---|
| **Scoring progress** (`FR-SCORE-13`) | Check transitions `pending → running → succeeded/failed/na` | `opacity` (0.65 → 1.0) on status row; slow `opacity` pulse (0.55 ↔ 1.0 over 1400 ms, < 0.75 Hz) on running indicator | `200ms` `--ease-standard` (pulse ≤ 0.75 Hz) | Static icon + text badge change immediately (`0ms`); `aria-live="polite"` region announces e.g. `"Check 02 finished: FAIL"` and `"Scoring finished: version ready for review"`. |
| **Evidence highlight & scroll** (`FR-REVIEW-10`) | Clicking or pressing `J`/`K` on a finding card | `opacity` (0.2 → 1.0) and `transform: scale(0.98 → 1.0)` on artwork bounding box; `scrollIntoView({ behavior: 'smooth', block: 'center' })` | `200ms` `--ease-standard` | Instant highlight (`0ms`, solid `#1D4ED8` border) + `scrollIntoView({ behavior: 'auto', block: 'center' })`; card `aria-current="true"` updates. |
| **Dialog & drawer** | Opening/closing `DecisionDialog`, `ShortcutHelpDialog`, mobile nav | `opacity` (0 → 1) and `transform: translateY(4px → 0)` or `scale(0.98 → 1)` | `200ms` `--ease-standard` open · `120ms` `--ease-exit` close | Instant open/close (`0ms`, `opacity: 1` immediately); Radix focus trap moves focus inside dialog and restores to trigger on close. |
| **Action toast** | Submit, Approve, Reject, Release, or Copy-link succeeds | `opacity` (0 → 1) and `transform: translateY(8px → 0)` | `200ms` `--ease-standard` enter · `300ms` `--ease-exit` auto-dismiss | Instant appear/disappear (`0ms`); rendered in `role="status"` (`aria-live="polite"`) so screen readers announce confirmation without stealing focus. |
| **Notification badge** | Unread count increments (`NotificationBell`) | `transform: scale(0.85 → 1)` on badge pill | `120ms` `--ease-standard` | Instant count update (`0ms`); button `aria-label` updates dynamically (`"Notifications, 3 unread"`). |
| **Loading skeletons** | Initial data fetch on tables/cards | Slow `opacity` shimmer (0.5 ↔ 0.85 over 1600 ms, 0.625 Hz) | `1600ms` cycle (< 1 Hz) | Static `#ECE8DC` placeholder blocks (`animation: none`) with `aria-busy="true"` on container. |
| **Queue row change** | Decision settles a version on `SCR-12` / `SCR-13` | `opacity` (1 → 0) fade before removal from filtered list | `200ms` `--ease-exit` | Instant row removal (`0ms`); polite live announcement `"AS-103 v1 removed from review queue"` and focus moves to next row or queue heading. |

### 6.2.4 Semantic Colours, Icons, and Labels

Every indicator renders **background tint + border + Lucide 24 px icon + text label**:

| Category | Code / State | Label | Icon (`lucide-react`) | Visual token |
|---|---|---|---|---|
| **Band** | `pass` | `PASS` | `CheckCircle2` | `--pass-bg` / `--pass-text` / `--pass-border` |
| **Band** | `review` | `REVIEW` | `AlertTriangle` | `--review-bg` / `--review-text` / `--review-border` |
| **Band** | `fail` | `FAIL` | `XCircle` | `--fail-bg` / `--fail-text` / `--fail-border` |
| **Band** | `na` | `N/A` | `MinusCircle` | `--na-bg` / `--na-text` / `--na-border` |
| **Version status** | `draft` | `Draft` | `FileEdit` | `--na-bg` / `--text-secondary` |
| **Version status** | `discarded` | `Discarded` | `Trash2` | `--na-bg` / `--text-muted` |
| **Version status** | `scoring` | `Scoring` | `Loader2` | `--info-bg` / `--info-text` |
| **Version status** | `scoring_failed` | `Scoring failed` | `AlertOctagon` | `--fail-bg` / `--fail-text` |
| **Version status** | `in_review` | `In review` | `Eye` | `--info-bg` / `--info-text` |
| **Version status** | `approved` | `Approved` | `BadgeCheck` | `--pass-bg` / `--pass-text` |
| **Version status** | `rejected` | `Rejected` | `Ban` | `--fail-bg` / `--fail-text` |
| **Version status** | `released` | `Released` | `Lock` | `--pass-bg` / `--pass-text` |
| **Derived label** | `superseded` (ADR-043) | `Superseded` | `History` | `--review-bg` / `--review-text` (shown beside `Approved` when newer non-discarded version exists) |
| **Run state** | `pending` / `running` / `succeeded` / `failed` / `na` | `Waiting` / `Running` / `Done` / `Failed` / `N/A` | `Clock` / `Loader2` / `Check` / `XCircle` / `MinusCircle` | `--na-bg` / `--info-bg` / band token / `--fail-bg` / `--na-bg` |
| **Campaign status** | `active` / `locked` / `archived` | `Active` / `Locked` / `Archived` | `PlayCircle` / `PauseCircle` / `Archive` | `--pass-bg` / `--review-bg` / `--na-bg` |
| **Flag** | `escalated` | `Escalated` | `Flag` | `--escalated-bg` / `--escalated-text` |
| **Flag** | `manual_check` | `Manual check` | `ClipboardCheck` | `--review-bg` / `--review-text` |
| **Flag** | `suspected_injection` | `Suspected injection` | `ShieldAlert` | `--escalated-bg` / `--escalated-text` |
| **Flag** | `reused` | `Reused result` | `Repeat` | `--na-bg` / `--text-secondary` |

### 6.2.5 Component Inventory

**Strict data-decoupling rule:** Every component below accepts **only typed props** (inferred from `fixtures/schemas/`). No component imports `fixtures/data/*.json`, contains hard-coded IDs, user names, campaign names, or scores, or hard-codes user-visible messages (all static labels/messages come from §6.5 Copy Deck). Pages load data solely through the §6.6 Data-Access Layer.

| Component | Purpose | Typed Props (from `fixtures/schemas/`) | States | Accessibility Notes | Used on Screens |
|---|---|---|---|---|---|
| `AppShell` | Top bar, role-aware nav, breadcrumbs, user menu, live toast region | `user: SessionUser`, `unreadCount: number`, `activeRoute: string`, `breadcrumbs: BreadcrumbItem[]`, `children: ReactNode` | Desktop nav, mobile drawer (`<768px`), skip-link visible on focus | Skip-to-main link first in tab order; `<nav aria-label="Primary">`; `aria-current="page"` | `SCR-04..26` |
| `BandBadge` | Renders `PASS`, `REVIEW`, `FAIL`, `N/A` with colour + icon + text | `band: Band`, `size?: 'sm' \| 'md'`, `isOverride?: boolean` | 4 bands, optional `(Overridden)` suffix | Never colour-only; screen-reader text includes `"Effective band"` when overridden | `SCR-05, 07, 10, 11, 12, 13, 15, 17, 23` |
| `StatusBadge` | Renders version, run, campaign, or pack status + optional `Superseded` chip | `status: VersionStatus \| RunStatus \| CampaignStatus \| RulePackStatus`, `isSuperseded?: boolean` | All enum statuses + `Superseded` | Distinct icon + text label per status | `SCR-04..18, 20..22` |
| `ScoreDisplay` | Shows final score, raw model score when different, and `G1`–`G7` explanation (`FR-SCORE-06`) | `modelScore: number \| null`, `finalScore: number \| null`, `band: Band`, `gatesApplied: ScoreGate[]`, `reused: boolean`, `scopeNote?: string \| null` | Scored, adjusted by gates, `N/A`, reused, failed (no score) | Tabular numerals; explicit text explanation `"Model scored 95; lowered to 30 by G1"` | `SCR-10, 11, 13` |
| `FindingCard` | Displays one finding with verified quote badge, rule code, region label, and uncertainty | `finding: Finding`, `ruleCode: string`, `ruleTitle: string`, `isSelected: boolean`, `onSelect: (findingId: string) => void` | Default, selected, `quoteVerified=false`, `suspected_injection`, `manual_check` | Button/focusable card with `aria-pressed={isSelected}`; quotes/evidence rendered strictly as text nodes (`T10`) | `SCR-10, 11, 13` |
| `ArtworkViewer` | Renders PNG/JPG or lazy-loaded `pdfjs-dist` (`isEvalSupported: false`), evidence boxes, and text region list | `fileUrl: string`, `mime: 'image/png' \| 'image/jpeg' \| 'application/pdf'`, `pageCount: number`, `currentPage: number`, `zoom: number`, `highlights: FindingHighlight[]`, `selectedFindingId: string \| null`, `onPageChange`, `onZoomChange`, `onSelectFinding`, `linkFailed?: boolean`, `onReload?` | Loading, slow (after 12 s, with `Load again`), image mode, PDF sandbox mode, zoom 50%–300%, file error with `Load again` | **Text equivalent:** paired interactive list of all evidence regions with page & coordinates (`NFR-A11Y-02`); `isEvalSupported: false` (`NFR-SEC-05`); lazy import of `pdfjs-dist` (`NFR-PERF-06`) | `SCR-10, 11, 13, 21` |
| `ManualCheckChecklist` | Interactive checklist of `manual_check` findings required before Approve (`P-02`) | `items: ManualCheckItem[]`, `checkedIds: string[]`, `disabled: boolean`, `disabledReason?: string`, `onToggle: (findingId: string, checked: boolean) => void` | All ticked, incomplete, read-only/disabled | Native `<input type="checkbox">` inside `<fieldset><legend>`; shows missing count | `SCR-13` |
| `ApprovalReadinessBar` | Sticky header bar listing Approve blockers with jump links (`ADR-051`) | `blockers: ApprovalBlocker[]`, `canApprove: boolean`, `onJumpToBlocker: (targetId: string) => void` | Ready to approve (green), blocked (list of pills) | `aria-live="polite"` updates count as items are resolved | `SCR-13` |
| `DecisionDialog` | Radix dialog for Approve, Override, Reject (Checker/Admin), Escalate, Resolve, Confirm N/A | `mode: DecisionKind`, `version: AssetVersion`, `targetCheck?: CheckType`, `isSubmitting: boolean`, `error: ApiError \| null`, `onSubmit: (payload) => void`, `onClose` | Closed, editing, validation error, submitting, `STALE_VERSION` | Focus trapped; `Escape` closes; Override validates reason ≥ 20 chars + evidence file ≤ 10 MB; Reject validates ≥ 10 chars; sends `{ versionId, expectedStatus, idempotencyKey }` | `SCR-13, 14, 15` |
| `ScoringProgressPanel` | Shows per-check scoring state (`01`, `02`, `03`) with 2/4/8/15 s backoff status (`FR-SCORE-13`) | `runs: CheckRun[]`, `versionStatus: VersionStatus`, `nextRefreshSeconds: number \| null`, `canRetry: boolean`, `onRetry: () => void` | `scoring` (polling), `scoring_failed` (with Retry), settled | `aria-live="polite"` announces state changes; stopped automatically once settled | `SCR-10` |
| `ReleaseGateChecklist` | Lists Release Gates `1`–`7` with pass/fail status and plain-word blocker messages (`FR-REL-02/03`) | `gates: ReleaseGateStatus[]`, `compact?: boolean` | All 7 pass, ≥ 1 failed with plain explanation | Explicit text `"Pass"` / `"Blocked"` + icon for every gate | `SCR-15, 16` |
| `HistoryTimeline` | Chronological SGT timeline of `audit_event` rows with readable IDs (`FR-HIST-02`) | `events: AuditEvent[]`, `canViewDenied: boolean`, `printable?: boolean`, `onPrint?: () => void` | Normal, filtered, print-ready (`@media print`) | Semantic `<ol>` timeline; timestamps formatted `YYYY-MM-DD HH:mm:ss SGT`; denied/blocked rows excluded by server & filtered cleanly | `SCR-10, 13, 17, 18` |
| `VersionListRow` | Asset version row showing number, status, `Superseded` chip, overall band, preparer, date | `version: VersionSummary`, `isLatest: boolean`, `onOpen`, `onCompare?` | All 8 statuses + `Superseded` | Row links have descriptive accessible names (`"AS-101 version 2, Approved, Superseded"`) | `SCR-07` |
| `ComparisonView` | Side-by-side + opacity-overlay viewer + metadata/claims/findings diff (`FR-ASSET-07`, `ADR-049`) | `previous: VersionDetailResponse`, `current: VersionDetailResponse`, `syncLocked: boolean`, `overlayOpacity: number`, `onToggleSync`, `onOverlayOpacityChange` | Side-by-side locked, unlocked, overlay blend (0–100%) | Keyboard toggle for sync lock and overlay slider (`aria-valuetext`); diff lists use semantic `<dl>` / `<ul>` | `SCR-11` |
| `CopyableLinkField` | Read-only URL field with one-click Copy button for invitations & password resets (`ADR-042`, `P-04`) | `label: string`, `url: string`, `expiresAt: string`, `emailStatus: EmailStatus`, `onCopy` | Ready, copied (`2000ms` confirmation), email failed warning | `aria-live="polite"` announces `"Link copied to clipboard"`; input `readOnly` selectable | `SCR-06, 25` |
| `NotificationBell` | Header trigger with unread badge and quick dropdown (`FR-NOTIF-01`) | `unreadCount: number`, `recentItems: Notification[]`, `onMarkRead`, `onViewAll` | 0 unread, N unread, loading | `aria-label` states unread count; dropdown traps or restores focus cleanly | `SCR-04..26` |
| `ErrorBanner` | Accessible error alert rendering plain copy and `requestId` (`FR-OPS-02`) | `error: { code: ApiErrorCode; message: string; requestId: string }`, `onDismiss?`, `onReload?` | Inline alert, reload action on `STALE_VERSION` | `role="alert"` (`aria-live="assertive"`); copies `requestId` cleanly without leaking stack traces | All screens |
| `DataNoticeBanner` | Non-dismissible upload notice (`FR-ASSET-01`, `ADR-022`) | `noticeText: string`, `acknowledged?: boolean` | Visible before file selection | `role="note"` above file dropzone; visible prior to opening file picker (`AC-ASSET-01.6`) | `SCR-08` |
| `ShortcutHelpDialog` | Modal listing Review screen keyboard shortcuts, with a switch that turns single-key shortcuts on or off (`FR-REVIEW-10`, `ADR-050`, WCAG 2.1.4) | `open: boolean`, `shortcuts: ShortcutDefinition[]`, `shortcutsEnabled: boolean`, `onToggleShortcuts: (enabled: boolean) => void`, `onClose: () => void` | Open, closed; shortcuts on, off | Triggered by `?`; `Escape` closes and returns focus | `SCR-13` |
| `ConfirmDialog` | Reusable confirmation modal for irreversible actions | `open: boolean`, `title: string`, `body: string`, `confirmLabel: string`, `variant: 'primary' \| 'destructive'`, `isSubmitting: boolean`, `onConfirm`, `onCancel` | Closed, open, submitting | Cancel focused or first in tab order for destructive confirmations | `SCR-06, 09, 15, 22` |

---

## 6.3 Navigation and Information Architecture

### 6.3.1 Site Map

```text
Public (Unauthenticated)
├── /sign-in                                  (SCR-01)
├── /invite/:token                            (SCR-02)
└── /reset-password/:token                    (SCR-03)

Authenticated Workspace (AppShell)
├── /                                         Home: Campaigns & My Work (SCR-04)
├── /notifications                            Notifications (SCR-19)
├── /review-queue                             Review Queue [Checker] (SCR-12)
├── /escalations                              Escalation List [Admin] (SCR-14)
├── /releases                                 Release List [Admin] (SCR-15)
│   └── /releases/:releaseId                  Release Detail: Manifest & Export [Admin, Org admin] (SCR-16)
├── /analytics/overrides                      Override-Rate Analytics [Admin, Org admin] (SCR-23)
├── /campaigns/:campaignId                    Campaign Overview (SCR-05)
│   ├── /settings                             Campaign Settings [Admin, Org admin] (SCR-06)
│   ├── /activity                             Campaign Activity [Admin, Org admin] (SCR-18)
│   └── /assets/:assetId                      Asset Detail & Version List (SCR-07)
│       ├── /upload                           Upload New Version [Maker] (SCR-08)
│       └── /versions/:versionId              Version Detail & Scoring Results (SCR-10)
│           ├── /draft                        Draft Editor [Preparer] (SCR-09)
│           ├── /compare                      Version Comparison (SCR-11)
│           ├── /review                       Review Screen [Checker] (SCR-13)
│           └── /history                      Version History (SCR-17)
└── /admin [Org admin]
    ├── /admin/guidelines                     Guidelines Library & Upload (SCR-20)
    │   └── /:guidelineId/rules               Rule Review (SCR-21)
    ├── /admin/rule-packs                     Rule Packs (SCR-22)
    ├── /admin/ai-usage                       AI Usage & Deep Health (SCR-24)
    └── /admin/users                          Users & Password Resets (SCR-25)

System Errors
└── /404, /403, /error                        Error States (SCR-26)
```

### 6.3.2 Navigation and Shared-Screen Visibility by Role (`SRS.md` §2.2–2.3)

| Role | Primary Navigation Items Shown | Shared-Screen Differences (`SCR-04..17`) |
|---|---|---|
| **Maker** | Home · Campaigns · Notifications | Creates assets (`SCR-05`), uploads new versions (`SCR-07/08`), edits draft & submits/retries (`SCR-09/10`). Denied/blocked history rows are omitted (`SCR-17`). Cannot open Review/Release queues (`SCR-26` `403`). |
| **Checker** | Home · Campaigns · **Review Queue** · Notifications | Sees Review Queue (`SCR-12`) excluding versions they prepared. On `SCR-13`, can Override, Confirm N/A, Tick Manual Checks, Escalate, Reject, Approve. Denied/blocked history rows omitted (`SCR-17`). |
| **Admin** | Home · Campaigns · **Escalations** · **Releases** · **Override Rate** · Notifications | On `SCR-05`, can access Settings (`SCR-06`) and Campaign Activity (`SCR-18`). Can discard drafts (`SCR-09`), retry failed scoring (`SCR-10`), resolve escalations (`SCR-14`), release or Admin-reject (`SCR-15`), download exports (`SCR-16`), and view denied/blocked rows (`SCR-17/18`). |
| **Org admin** | Home · Campaigns · **Override Rate** · **Guidelines** · **Rule Packs** · **AI Usage** · **Users** · Notifications | Can view any campaign (`SCR-05`, `SCR-06`, `SCR-18`) and download exports (`SCR-16`), create campaigns (`SCR-04`), manage rules/packs/AI/users (`SCR-20..25`), and view denied/blocked history (`SCR-17`). Cannot decide on or release versions unless also holding campaign `checker`/`admin` role. |
| **Multi-role user** (e.g., Dung: `maker` + `checker`) | Union of navigation items for all held roles | Sees Review Queue (`SCR-12`), but versions they prepared are automatically excluded. If opening a version they prepared via direct URL on `SCR-13`, decision controls render disabled with `"You prepared this version"` (`SEPARATION_OF_DUTIES`). On `SCR-15`, a version they approved or prepared shows Release disabled with `"You approved this version"` or `"You prepared this version"`. |

---

## 6.4 Screens

### SCR-01 Sign In
- **Route:** `/sign-in`
- **Roles:** Public (unauthenticated); authenticated users redirect to `/`.
- **Use cases:** UC-11 · **FRs:** FR-AUTH-01 · **Acceptance criteria shown here:** AC-AUTH-01.1, AC-AUTH-01.2, AC-AUTH-01.3
- **Purpose:** Authenticates an invited user with email and password into a same-origin session cookie.
- **Wireframe:**
```text
┌──────────────────────────────────────────────────────────┐
│  Brand Compliance AI                                     │
│  ┌────────────────────────────────────────────────────┐  │
│  │ Sign in                                            │  │
│  │ Invitation-only workspace. No self-registration.   │  │
│  │                                                    │  │
│  │ Email          [_______________________________]   │  │
│  │ Password       [_______________________________]   │  │
│  │                                                    │  │
│  │ [ Sign in ]                                        │  │
│  │ Need a password reset? Contact your org admin.     │  │
│  └────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Card stretches to 100% width with `16px` horizontal padding.
- **Data:** `signIn({ email, password })`; fixtures: `users.json` (`usr_mai`, `usr_chi`, `usr_an`, `usr_dung`, `usr_olivia`).
- **Components:** `ErrorBanner`, `react-hook-form` fields with `--border-control`.
- **Actions:** `Sign in` button → `POST /api/auth/sign-in` → redirects to `/` on success; disabled while submitting.
- **States:** loading (button spinner `"Signing in..."`) · empty (blank form) · error `VALIDATION_FAILED` (invalid email or empty password) · invalid credentials (generic message `"Email or password is incorrect."`) · error `RATE_LIMITED` (`"Too many failed attempts. Wait 15 minutes before trying again."`) · error `INTERNAL` (shows `requestId`).
- **Keyboard and screen reader:** `Email` auto-focused on mount; Tab order `Email → Password → Show/Hide Password → Sign in`; `Enter` submits; `ErrorBanner` uses `role="alert"`.

### SCR-02 Accept Invitation
- **Route:** `/invite/:token`
- **Roles:** Public (invitee holding single-use token).
- **Use cases:** UC-11 · **FRs:** FR-AUTH-02, FR-AUTH-03 · **Acceptance criteria shown here:** AC-AUTH-03.1, AC-AUTH-03.2
- **Purpose:** Lets an invited user verify their campaign roles, set a display name and compliant password, and join the campaign.
- **Wireframe:**
```text
┌──────────────────────────────────────────────────────────┐
│  Accept invitation                                       │
│  Campaign: Nera Q1 Launch  ·  Roles: Maker, Checker      │
│  Email: dung@example.com (locked)                        │
│                                                          │
│  Display name     [Dung Tran______________________]      │
│  Password         [_______________________________]      │
│  (12–128 chars, not your email, not a common password)   │
│  Confirm password [_______________________________]      │
│                                                          │
│  [ Activate account & join campaign ]                    │
└──────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Single-column card; role badges wrap cleanly.
- **Data:** `getInvitation(token)`, `acceptInvitation({ token, displayName, password })`; fixtures: `invitations.json` (`inv_pending_01`, `inv_expired_01`).
- **Components:** `StatusBadge`, `ErrorBanner`.
- **Actions:** `Activate account & join campaign` → `POST /api/invitations/:token/accept` → creates/updates user & roles, signs in, redirects to `/campaigns/:campaignId`. Disabled if password rules fail client Zod check.
- **Existing account:** when `getInvitation` says `accountExists`, the card shows campaign, roles and email, then **Sign in to join** (to `/sign-in?next=/invite/:token`); once signed in as that email it shows only **Join campaign**. Signed in as another email, it says so and offers **Sign out** (AC-AUTH-03.3).
- **States:** loading (validating token) · expired/used/revoked token (`"This invitation link is invalid or expired. Ask your campaign Admin for a new link."`) · `VALIDATION_FAILED` (password < 12 chars, > 128 chars, equals email, or common password) · `INTERNAL`.
- **Keyboard and screen reader:** Password requirements linked via `aria-describedby`; invalid fields receive `aria-invalid="true"` and inline error text.

### SCR-03 Reset Password
- **Route:** `/reset-password/:token`
- **Roles:** Public (user holding org-admin issued single-use 24 h reset token).
- **Use cases:** UC-11 · **FRs:** FR-AUTH-04 · **Acceptance criteria shown here:** AC-AUTH-04.1
- **Purpose:** Allows a user with an org-admin reset link to set a new password and revoke all prior sessions.
- **Wireframe:**
```text
┌──────────────────────────────────────────────────────────┐
│  Reset password                                          │
│  Account: m***@example.com · Expires: 2026-12-08 10:00 SGT│
│  New password     [_______________________________]      │
│  Confirm password [_______________________________]      │
│  [ Save new password ]                                   │
└──────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Single-column card, 100% width.
- **Data:** `validateResetToken(token)`, `resetPassword({ token, password })`; fixtures: `password-resets.json` (`rst_valid_01`, `rst_expired_01`).
- **Components:** `ErrorBanner`.
- **Actions:** `Save new password` → `POST /api/password-resets/:token/confirm` → invalidates old sessions and redirects to `/sign-in` with confirmation toast.
- **States:** loading · expired/used token (`"This reset link has expired or was already used. Ask an org admin for a new link."`) · `VALIDATION_FAILED` · `INTERNAL`.
- **Keyboard and screen reader:** `New password` focused on mount; policy hints bound via `aria-describedby`.

### SCR-04 Home — My Campaigns & Work
- **Route:** `/`
- **Roles:** All signed-in users; "Create campaign" button shown only to `org_admin`.
- **Use cases:** UC-11, UC-13 · **FRs:** FR-CAMP-01, FR-CAMP-05, FR-REVIEW-01, FR-REL-01, FR-NOTIF-01 · **Acceptance criteria shown here:** AC-CAMP-01.1, AC-CAMP-01.2
- **Purpose:** Provides a role-tailored landing view of active campaigns, pending work items, and campaign creation for org admins.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Brand Compliance AI   Home  Review Queue (12)  Releases (2)   🔔(4) Mai │
├─────────────────────────────────────────────────────────────────────────┤
│ My Campaigns                                      [ + Create campaign ] │
│ ┌──────────────────────┐ ┌──────────────────────┐ ┌───────────────────┐ │
│ │ Nera Q1 Launch [Act] │ │ Nera SG Print [Lock] │ │ Nera 2025 [Arch]  │ │
│ │ End: 2027-01-31 SGT  │ │ End: 2027-02-15 SGT  │ │ End: 2026-11-30   │ │
│ │ Roles: Maker         │ │ Roles: Checker       │ │ Roles: Viewer     │ │
│ │ In review: 12 · Rel:1│ │ In review: 1 · Rel:0 │ │ Released: 1       │ │
│ └──────────────────────┘ └──────────────────────┘ └───────────────────┘ │
│ Quick Work Queue (Versions awaiting your role action)                   │
│  AS-104 v1 · In review · Needs Checker decision · Deadline 2027-01-15   │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Campaign cards stack 1-up; Create campaign modal fills viewport width.
- **Data:** `listCampaigns()`, `createCampaign(...)`, `listNotifications()`; fixtures: `campaigns.json` (`cmp_q1`, `cmp_q2`, `cmp_2025`), `memberships.json`.
- **Components:** `AppShell`, `StatusBadge`, `NotificationBell`, `ErrorBanner`, Radix Dialog (Create campaign).
- **Actions:** Click campaign card → `/campaigns/:campaignId`; `Create campaign` (org admin only) → opens dialog → `POST /api/campaigns` → adds campaign and opens overview; hidden for non-org-admins (direct API returns `FORBIDDEN`).
- **States:** loading (skeleton cards) · empty (`"You are not assigned to any campaigns yet. Ask your campaign Admin for an invitation."`) · `VALIDATION_FAILED` (duplicate active campaign name or end date before today) · `FORBIDDEN`.
- **Keyboard and screen reader:** Campaign cards use `<a href>` inside semantic `<ul>` list; Create campaign dialog traps focus and returns to button on close.

### SCR-05 Campaign Overview
- **Route:** `/campaigns/:campaignId`
- **Roles:** Campaign members and `org_admin`; "New asset" shown to `maker` on `active` campaigns; "Settings" and "Activity" tabs shown to `admin` and `org_admin`.
- **Use cases:** UC-01, UC-11 · **FRs:** FR-CAMP-05, FR-CAMP-06 · **Acceptance criteria shown here:** AC-CAMP-05.1, AC-CAMP-06.1
- **Purpose:** Summarizes campaign stage counts across latest asset versions and lists every asset with filters and creation entry.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Nera Q1 Launch  [Active]  Owner: An   Deadline: 2027-01-15  End: Jan 31 │
│ Tabs: [ Overview ]  [ Settings ]  [ Activity ]          [ + New asset ] │
├─────────────────────────────────────────────────────────────────────────┤
│ Stage counts (latest version per asset):                                │
│ Draft: 1 | Scoring: 2 | In review: 12 | Approved: 2 | Released: 1 | Rej:2│
├─────────────────────────────────────────────────────────────────────────┤
│ Filters: Status [All▾]  Channel [All▾]  Band [All▾]  Search [_______]   │
│ Asset ID │ Name                  │ Latest │ Status     │ Overall │ Prep │
│ AS-101   │ Standee Orchard Road  │ v3     │ Released   │ PASS    │ Mai  │
│ AS-102   │ Brochure Cashback     │ v2     │ In review  │ FAIL    │ Mai  │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Stage chips wrap 2×3; table wraps in horizontal scroll container with sticky first column (`AS-101`).
- **Data:** `getCampaignOverview(campaignId, filters)`, `createAsset(campaignId, { name })`; fixtures: `campaigns.json`, `assets.json`, `versions.json`.
- **Components:** `AppShell`, `StatusBadge`, `BandBadge`, `@tanstack/react-table`, `ErrorBanner`.
- **Actions:** Filter controls → client/query filter update; `+ New asset` → inline dialog (`name` required) → `POST /api/campaigns/:id/assets` → navigates to `/campaigns/:id/assets/:assetId`. Disabled with `"Campaign is locked — new assets disabled"` when `locked`/`archived`; hidden for non-Makers.
- **States:** loading · empty (`"No assets match these filters"` or `"No assets yet. Create the first asset to upload v1."`) · `CAMPAIGN_INACTIVE` · `NOT_FOUND` (non-member).
- **Keyboard and screen reader:** Stage summary cards read as `<dl>` definitions; sortable column headers use `aria-sort`.

### SCR-06 Campaign Settings
- **Route:** `/campaigns/:campaignId/settings` (sub-tabs: `details`, `members`, `packs`, `marks`)
- **Roles:** Campaign `admin` and `org_admin`; others redirected to `SCR-26` (`403`).
- **Use cases:** UC-10, UC-11, UC-15 · **FRs:** FR-CAMP-02, FR-CAMP-03, FR-CAMP-04, FR-AUTH-02, FR-ROLE-01, FR-ROLE-02 · **Acceptance criteria shown here:** AC-CAMP-02.1, AC-CAMP-02.2, AC-CAMP-03.1, AC-CAMP-03.2, AC-CAMP-04.1, AC-CAMP-04.2, AC-AUTH-02.1, AC-AUTH-02.2, AC-ROLE-02.1, AC-ROLE-02.2
- **Purpose:** Configures campaign dates, lifecycle status (`active`/`locked`/`archived`), team invitations/roles, channel rule-pack mappings, and allowed third-party marks.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Nera Q1 Launch — Settings                                               │
│ Sub-tabs: [ Details & Status ] [ Members & Invites ] [ Rule Packs ] [ Marks ]│
├─────────────────────────────────────────────────────────────────────────┤
│ (Members tab example)                                                   │
│ Invite member: Email [__________] Roles [x]Maker [ ]Checker [ ]Admin    │
│                [ Send invitation ]                                      │
│ Latest invitation link (copy if email fails):                           │
│ ┌───────────────────────────────────────────────────────┬────────────┐  │
│ │ https://bca.example.workers.dev/invite/tok_...        │ [Copy link]│  │
│ └───────────────────────────────────────────────────────┴────────────┘  │
│ Note: Email delivery status: failed (use copyable link above)           │
│                                                                         │
│ Current Members:                                                        │
│ Mai Lee   · mai@example.com   · [x]Maker [ ]Checker [ ]Admin  [Save]    │
│ Dung Tran · dung@example.com  · [x]Maker [x]Checker [ ]Admin  [Save]    │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Sub-tabs become scrollable pill strip; member rows stack vertically.
- **Data:** `updateCampaign`, `listCampaignMembers`, `inviteMember`, `updateMemberRoles`, `listCampaignPacks`, `setCampaignPack`, `listAllowedMarks`, `createAllowedMark`, `endAllowedMark`; fixtures: `campaigns.json`, `memberships.json`, `invitations.json`, `campaign-packs.json`, `allowed-marks.json`.
- **Components:** `AppShell`, `StatusBadge`, `CopyableLinkField`, `ConfirmDialog`, `ErrorBanner`.
- **Actions:** Save settings → `PATCH /api/campaigns/:id`; Lock/Unlock/Archive → `ConfirmDialog` (`Archive` warns irreversible); Invite member → `POST /api/campaigns/:id/invitations` → renders `CopyableLinkField` immediately regardless of email status (`ADR-042`); Remove role → disabled if removing the last Admin (`VALIDATION_FAILED` `"Cannot remove the last campaign Admin"`); Map pack → `PUT /api/campaigns/:id/packs/:channel` (published packs matching market+channel only); Add allowed mark (PNG/JPG ≤ 5 MB, SVG refused, `permissionRef` required) / End mark validity early (never deleted).
- **States:** loading · empty (no marks/invitations) · `VALIDATION_FAILED` (SVG mark, missing `permissionRef`, draft/revoked pack, last Admin removal) · `FORBIDDEN` · `archived` read-only state (all inputs disabled with `"Campaign is archived"`).
- **Keyboard and screen reader:** Radix Tabs (`ArrowLeft`/`ArrowRight` between sub-tabs); `CopyableLinkField` announces copy confirmation politely.

### SCR-07 Asset Detail & Version List
- **Route:** `/campaigns/:campaignId/assets/:assetId`
- **Roles:** Campaign members and `org_admin`; "Upload new version" shown only when user is `maker`, campaign is `active`, AND no version is in flight (`draft`, `scoring`, `in_review`).
- **Use cases:** UC-01, UC-05, UC-08 · **FRs:** FR-ASSET-01, FR-ASSET-08 · **Acceptance criteria shown here:** AC-ASSET-01.4, AC-ASSET-01.7, AC-ASSET-08.1, AC-ASSET-08.2
- **Purpose:** Lists all versions of an asset newest-first, marks `Superseded` approvals, and enforces the one-version-in-flight rule.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Campaign: Nera Q1 Launch  >  AS-101 Standee Orchard Road                │
│ [ + Upload new version ]  (or banner: "v3 is in review; new upload off")│
├─────────────────────────────────────────────────────────────────────────┤
│ v3 · Latest  · [Released] · Overall: [PASS] · Prep: Mai · 2026-12-06 SGT│
│    Actions: [ View version ] [ Compare with v2 ] [ History ]            │
│ v2 · [Approved] [Superseded] · Overall: [PASS] · Prep: Mai · 2026-12-05 │
│    Actions: [ View version ] [ Compare with v1 ] [ History ]            │
│ v1 · [Rejected] · Overall: [FAIL] · Prep: Mai · 2026-12-04 SGT          │
│    Actions: [ View version ] [ History ]                                │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* `VersionListRow` stacks metadata vertically with full-width action links.
- **Data:** `getAssetWithVersions(campaignId, assetId)`; fixtures: `assets.json`, `versions.json` (`AS-101 v1..v3`, `AS-102 v1..v2`, `AS-116 v1..v3`).
- **Components:** `AppShell`, `VersionListRow`, `StatusBadge`, `BandBadge`, `ErrorBanner`.
- **Actions:** `Upload new version` → navigates to `SCR-08` (hidden per `AC-ASSET-08.1` when a version is `draft`, `scoring`, or `in_review`, replaced by an info note explaining why); `View version` → `SCR-10` (or `SCR-09` if `draft` and user is preparer); `Compare with v(n-1)` → `SCR-11`; `History` → `SCR-17`.
- **States:** loading · empty (newly created asset with 0 versions: shows `"No versions uploaded yet"` + primary `Upload v1` CTA for Maker) · `in_flight` banner · `CAMPAIGN_INACTIVE` banner · `NOT_FOUND`.
- **Keyboard and screen reader:** Version list rendered as `<ol>` ordered newest-first; `Latest` and `Superseded` exposed as text badges inside the heading/summary.

### SCR-08 Upload New Version
- **Route:** `/campaigns/:campaignId/assets/:assetId/upload`
- **Roles:** Campaign `maker` when campaign is `active` and no version is in flight.
- **Use cases:** UC-01, UC-08 · **FRs:** FR-ASSET-01 · **Acceptance criteria shown here:** AC-ASSET-01.1, AC-ASSET-01.2, AC-ASSET-01.3, AC-ASSET-01.5, AC-ASSET-01.6, AC-ASSET-01.7
- **Purpose:** Presents the mandatory third-party AI data notice before file selection, hashes the asset in the browser, validates PDF page count, and streams the upload to create a `draft` version.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Upload new version for AS-102 Brochure Cashback                         │
│ ┌─ Data Notice (ADR-022) ─────────────────────────────────────────────┐ │
│ │ ⚠ Only fictional or public material. Files are sent to a            │ │
│ │   third-party AI service whose free tier may use them to improve    │ │
│ │   its products.                                                     │ │
│ └─────────────────────────────────────────────────────────────────────┘ │
│ (If latest version is Approved: "Uploading creates v3 and supersedes v2")│
│                                                                         │
│ File (PNG, JPG, PDF · ≤ 20 MB · PDF ≤ 20 pages):                        │
│ [ Choose file or drag here ]   Selected: brochures.pdf (4.2 MB, 4 pages)│
│ Browser SHA-256: 8f3e9b...c4a1  [██████████] 100%                       │
│                                                                         │
│ [ Cancel ]                                     [ Upload & create draft ]│
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Single-column form; buttons stack full width.
- **Data:** `getAssetWithVersions(...)`, `uploadVersion(assetId, { file, sha256, pageCount, idempotencyKey })`; fixtures: `assets.json`, `versions.json` (`AS-101..120`).
- **Components:** `AppShell`, `DataNoticeBanner` (exact verbatim `FR-ASSET-01` text visible above picker before file choice), `ErrorBanner`.
- **Actions:** Choose file → client checks leading magic bytes, size ≤ 20 MB, lazy `pdfjs-dist` page count ≤ 20, computes Web Crypto SHA-256 → `Upload & create draft` → `POST /api/assets/:id/versions` → redirects to `SCR-09`. Disabled until file passes client checks & hash completes.
- **States:** hashing progress · uploading progress · `FILE_TYPE` · `FILE_TOO_LARGE` · `TOO_MANY_PAGES` · `HASH_MISMATCH` · `VERSION_IN_FLIGHT` · `CAMPAIGN_INACTIVE` · `RATE_LIMITED` (`P-12`: 30/hour).
- **Keyboard and screen reader:** `DataNoticeBanner` placed in DOM before `<input type="file">`; upload and hash progress announced via `aria-live="polite"`.

### SCR-09 Draft Editor
- **Route:** `/campaigns/:campaignId/assets/:assetId/versions/:versionId/draft`
- **Roles:** Preparer (`maker` who uploaded the version) while status is `draft`; campaign `admin` sees Discard button only.
- **Use cases:** UC-01 · **FRs:** FR-ASSET-02, FR-ASSET-03, FR-ASSET-04, FR-ASSET-05 · **Acceptance criteria shown here:** AC-ASSET-02.1, AC-ASSET-02.3, AC-ASSET-02.4, AC-ASSET-03.1, AC-ASSET-03.2, AC-ASSET-04.1, AC-ASSET-04.2, AC-ASSET-04.3, AC-ASSET-04.4, AC-ASSET-05.1, AC-ASSET-05.2
- **Purpose:** Lets the preparer fill the submission record (channel, intent, market, caption, landing link) and quantified claim register, then Submit for scoring or Discard the draft.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ AS-109 v1 [Draft] · (Standee) banners.pdf · SHA-256: 9c1a...7f20        │
├──────────────────────────────┬──────────────────────────────────────────┤
│ Artwork Preview (left 45%)   │ Submission Record & Claims (right 55%)   │
│                              │ Market: [SG (fixed)]                     │
│  [PDF / Image preview]       │ Channel*: [event ▾]  Intent*: [product▾] │
│  Page 1 of 1                 │ Caption (0/2200): [____________________] │
│                              │ Landing URL (https://): [______________] │
│                              │ [ Save record ]                          │
│                              │ ── Claim Register (CLM-…) ─────────────  │
│                              │ • CLM-014: "Zero FX fees" · Ref: Fee Sht │
│                              │   Limits: Min S$500 · Valid: 2027-03-31  │
│                              │ [ + Add claim ]                          │
│                              │ ───────────────────────────────────────  │
│                              │ [ Discard draft ]   [ Submit for scoring]│
└──────────────────────────────┴──────────────────────────────────────────┘
```
  *Narrow (375 px):* Artwork preview collapses into expandable accordion above the Submission Record form.
- **Data:** `getVersionDetail`, `updateSubmissionRecord`, `addClaim`, `updateClaim`, `deleteClaim`, `submitVersion`, `discardDraft`; fixtures: `versions.json` (`ver_as109_v1`), `claims.json` (`CLM-014`).
- **Components:** `AppShell`, `ArtworkViewer`, `StatusBadge`, `ConfirmDialog`, `ErrorBanner`.
- **Actions:** `Save record` → `PATCH /api/versions/:id/record`; `+ Add claim` (requires claim text + sourceRef, optional source file ≤ 10 MB PDF/PNG/JPG, limits, validUntil, location) → `POST /api/versions/:id/claims`; `Submit for scoring` → `ConfirmDialog` → `POST /api/versions/:id/submit` (with `idempotencyKey`) → navigates immediately to `SCR-10` (`scoring`); `Discard draft` → `ConfirmDialog` → `POST /api/versions/:id/discard` → navigates to `SCR-07`. Submit disabled if channel or intent missing; edits disabled if not preparer or status ≠ `draft`.
- **States:** loading · saving · empty claims (`"No claims added. Add any quantified rate, fee, or promotional claim shown in the artwork."`) · `VALIDATION_FAILED` (`http://` or `javascript:` landing link, missing claim sourceRef, caption > 2200) · `NO_PACK_FOR_CHANNEL` · `CAMPAIGN_INACTIVE` · `INVALID_TRANSITION` · `FORBIDDEN`.
- **Keyboard and screen reader:** Live character counter for caption (`aria-live="off"` with polite threshold alert at 2100/2200); claim modal traps focus.

### SCR-10 Version Detail & Scoring Results
- **Route:** `/campaigns/:campaignId/assets/:assetId/versions/:versionId`
- **Roles:** Campaign members and `org_admin`; `Retry` shown only to preparer or campaign `admin` when `scoring_failed` and latest version; `Open review` shown to `checker` ≠ preparer when `in_review`.
- **Use cases:** UC-02, UC-03, UC-14 · **FRs:** FR-ASSET-06, FR-SCORE-01 … 14 · **Acceptance criteria shown here:** AC-ASSET-06.1..06.3, AC-SCORE-01.1..01.4, AC-SCORE-06.1, AC-SCORE-06.2, AC-SCORE-10.1..10.3, AC-SCORE-13.1, AC-SCORE-13.2
- **Purpose:** Displays real-time scoring progress (at 2, 4, 8, then 15 s intervals), complete check explanations with raw vs. gated scores, evidence highlights, and Retry controls.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ AS-105 v1 · [Scoring failed] · Channel: social · Intent: product_offer  │
│ Actions: [ Retry failed checks ]  [ Compare ]  [ History ]              │
├──────────────────────────────┬──────────────────────────────────────────┤
│ ArtworkViewer (left 50%)     │ Scoring & Results (right 50%)            │
│  [Highlighted evidence box]  │ ┌─ Scoring Progress (Round 1) ─────────┐ │
│  Evidence Regions Text List: │ │ 01 Foreign logos: Done [PASS]        │ │
│  1. p.1 Top-right (NF-LG-09) │ │ 02 Brand docs: Failed (timeout)      │ │
│                              │ │ 03 MAS FSG-03: Done [REVIEW]         │ │
│                              │ └──────────────────────────────────────┘ │
│                              │ Overall: [REVIEW] · Pack: NF-PACK-...    │
│                              │ Check 03: Model 82 → Final 55 (Gate G7)  │
│                              │ ⚑ Suspected injection flagged            │
│                              │ Findings: [FindingCard list]             │
│                              │ Frozen Record & Claims (read-only)       │
└──────────────────────────────┴──────────────────────────────────────────┘
```
  *Narrow (375 px):* Stacks ArtworkViewer above Scoring & Results; evidence region text list sits immediately beneath viewer.
- **Data:** `getVersionDetail(versionId)`, `getVersionFileUrl(versionId)`, `getScoringProgress(versionId)`, `retryScoring(versionId)`; fixtures: `versions.json` (`ver_as105_v1`, `ver_as107_v1`, `ver_as108_v1`), `runs.json`, `results.json`, `findings.json`.
- **Components:** `AppShell`, `StatusBadge`, `BandBadge`, `ScoringProgressPanel`, `ScoreDisplay`, `FindingCard`, `ArtworkViewer`, `ErrorBanner`.
- **Pack and release links:** the pack line names each pack the runs used as `CODE@version`, with `(revoked)` when revoked, from the version detail itself (`packs`), so a revoked pack never shows as an id (bug report item 12). A `released` version shows `View release` → `SCR-16` (`releaseId`) to campaign `admin` and `org_admin`, the roles of `SCR-16` (KEM, 2026-12-21, bug report item 2).
- **Actions:** Automatic refresh schedule `2s → 4s → 8s → 15s` while status is `scoring` (stops on `in_review` or `scoring_failed`); `Retry failed checks` → `POST /api/versions/:id/retry` (creates round+1 for failed checks only, keeps succeeded results); `Download file` → fetches 5-min signed URL (`Content-Disposition: attachment`); clicking finding focuses region. Retry disabled with `"A newer version exists"` if not latest (`AC-SCORE-10.2`).
- **States:** `scoring` (mixed waiting/running/done) · `scoring_failed` (run error messages e.g. `"daily AI quota reached"`, `"AI service did not answer"`, `"AI could not assess"`) · `in_review` · `reused` badge · FSG-03 print scope note (`"FSG-03 formally covers digital media; applied to all channels by client decision"`) · `NOT_FOUND` (non-member).
- **Keyboard and screen reader:** `ScoringProgressPanel` live region announces check completions; finding cards link to evidence region text list without requiring mouse hover.

### SCR-11 Version Comparison
- **Route:** `/campaigns/:campaignId/assets/:assetId/versions/:versionId/compare`
- **Roles:** Campaign members and `org_admin` for any version with `versionNo > 1`.
- **Use cases:** UC-05 · **FRs:** FR-ASSET-07 · **Acceptance criteria shown here:** AC-ASSET-07.1, AC-ASSET-07.2, AC-ASSET-07.3
- **Purpose:** Compares the current version against its immediate predecessor side by side or via opacity overlay, listing metadata, claim, score, and finding diffs.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Compare AS-102: v1 [Rejected] vs v2 [In review] · Layout ≥ 1280 px      │
│ Controls: [x] Sync pan/zoom/page   Page [1/4 ▾]  Zoom [100% ▾]          │
│           Mode: (●) Side-by-side  ( ) Overlay [Opacity: 50% ────●────]  │
├───────────────────────────────────┬─────────────────────────────────────┤
│ Previous: v1 (Rejected)           │ Current: v2 (In review)             │
│ [ArtworkViewer v1]                │ [ArtworkViewer v2]                  │
│ Check 02: FAIL (22)               │ Check 02: REVIEW (58) (+36)         │
├───────────────────────────────────┴─────────────────────────────────────┤
│ Metadata & Claim Diff:                                                  │
│ • Caption changed (old vs new plain text diff)                          │
│ • Claim CLM-002 REMOVED · Claim CLM-005 ADDED                           │
│ Findings Diff:                                                          │
│ • RESOLVED: NF-AD-03 (Check 02) · NEW: NF-LG-04 (Manual check, Check 01)│
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (<1280 px):* Shows advisory banner `"Comparison view works best at 1280 px or wider"` and stacks v1/v2 viewers vertically; overlay mode remains usable.
- **Data:** `getVersionComparison(versionId)`, `getVersionFileUrl(prevId)`, `getVersionFileUrl(currId)`; fixtures: `versions.json` (`ver_as102_v1` vs `ver_as102_v2`, `ver_as101_v2` vs `ver_as101_v3`).
- **Components:** `AppShell`, `ComparisonView`, `ArtworkViewer`, `BandBadge`, `StatusBadge`, `ErrorBanner`.
- **Actions:** Toggle sync lock (`onToggleSync`), switch Side-by-side / Overlay + opacity slider (`onOverlayOpacityChange`), change page/zoom → pure client state (`ADR-049`, zero extra API calls).
- **States:** loading · missing predecessor (`NOT_FOUND` on v1) · `200%` zoom responsive wrap · plain-text safe caption/claim diff (`T10`).
- **Keyboard and screen reader:** Overlay opacity uses `<input type="range" min="0" max="100">` with `aria-valuetext="50% current version opacity"`; diffs grouped under clear `<h2>` landmarks.

### SCR-12 Review Queue
- **Route:** `/review-queue`
- **Roles:** Users holding `checker` in ≥ 1 campaign.
- **Use cases:** UC-04, UC-12 · **FRs:** FR-REVIEW-01 · **Acceptance criteria shown here:** AC-REVIEW-01.1, AC-REVIEW-01.2
- **Purpose:** Lists `in_review` versions awaiting Checker decision, strictly excluding versions prepared by the signed-in user, ordered by deadline, worst band, and age.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Review Queue (12 waiting)                                               │
│ Filters: Campaign [All▾] Channel [All▾] Band [All▾] [ ] Escalated only  │
├─────────────────────────────────────────────────────────────────────────┤
│ Version   │ Campaign       │ Ch     │ Overall │ 01 │ 02 │ 03 │ Flag │ Age│
│ AS-102 v2 │ Nera Q1 Launch │ print  │ [FAIL]  │REV │FAIL│FAIL│      │ 2d │
│ AS-103 v1 │ Nera Q1 Launch │ social │ [FAIL]  │FAIL│PASS│PASS│      │ 3d │
│ AS-105 v1 │ Nera Q1 Launch │ social │ [REVW]  │PASS│REV │REV │ ⚑Esc │ 1d │
│ AS-115 v1 │ Nera Q1 Launch │ web    │ [PASS]  │PASS│PASS│N/A │      │ 4h │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Horizontal scroll table with sticky Version column (`AS-102 v2`).
- **Data:** `listReviewQueue(filters)`; fixtures: `versions.json` (12 `in_review` versions, excluding `AS-104 v1` when signed in as Dung).
- **Components:** `AppShell`, `BandBadge`, `StatusBadge`, `@tanstack/react-table`, `ErrorBanner`.
- **Actions:** Filter dropdowns → re-query `listReviewQueue`; click row / `Review` link → navigates to `SCR-13`.
- **States:** loading · empty (`"No versions are waiting for your review right now."`) · `FORBIDDEN` (for pure Maker without Checker role).
- **Keyboard and screen reader:** Row click targets are explicit `<a>` links on `AS-102 v2`; escalated flag includes visible text `"Escalated"`.

### SCR-13 Review Screen
- **Route:** `/campaigns/:campaignId/assets/:assetId/versions/:versionId/review`
- **Roles:** Campaign `checker`; if the signed-in Checker is the version's preparer (e.g., Dung on `AS-104 v1`), the screen opens read-only with all decision actions disabled and `"You prepared this version"` shown (`SRS.md` §2.3, `UC-12`).
- **Use cases:** UC-04, UC-05, UC-06, UC-12 · **FRs:** FR-REVIEW-02 … 08, FR-REVIEW-10, FR-ROLE-04 · **Acceptance criteria shown here:** AC-REVIEW-02.1..02.4, AC-REVIEW-03.1..03.4, AC-REVIEW-04.1..04.3, AC-REVIEW-05.1, AC-REVIEW-05.2, AC-REVIEW-06.1, AC-REVIEW-06.2, AC-REVIEW-07.1, AC-REVIEW-08.1, AC-REVIEW-08.2, AC-REVIEW-10.1, AC-REVIEW-10.2, AC-REVIEW-10.3, AC-ROLE-04.2
- **Purpose:** Single workspace combining artwork inspection, AI check breakdowns, manual/N/A confirmations, overrides, escalation, rejection, and final approval.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ AS-103 v1 [In review] · Prep: Mai · Compare v0 (N/A) · History · [ ? ]  │
│ ApprovalReadinessBar: Blockers: 1 FAIL (Check 01) · 1 Manual check      │
│   [Jump to Check 01] [Jump to Manual check]  [Approve (blocked)] [Reject]│
├───────────────────────────────────┬─────────────────────────────────────┤
│ ArtworkViewer (left 55%)          │ Decisions & Checks (right 45%)      │
│  Page [1/1] Zoom [100%] [+][-][0] │ ── Check 01 Foreign logos [FAIL] ── │
│  [Artwork + #B91C1C highlight box]│ Model 88 → Final 24 (Gate G1)       │
│                                   │ Finding NF-LG-09 (verified quote)   │
│  Text list of evidence regions:   │ [ Override Check 01 ]               │
│  1. p.1 Top-right (x:0.72 y:0.08) │ ── Check 02 Brand [PASS] (84) ───── │
│                                   │ ── Check 03 MAS [PASS] (90) ─────── │
│  Submission Record & Claims:      │ ── Manual Checks (P-02) ──────────  │
│  Channel: social · Intent: offer  │ [ ] NF-LG-04 Logo near 144 px min   │
│  Caption (plain text)             │ ── Other Actions ────────────────── │
│  CLM-003: "Zero monthly fee"      │ [ Escalate to Admin ]               │
└───────────────────────────────────┴─────────────────────────────────────┘
```
  *Narrow (<1280 px):* Shows advisory banner `"Review screen is designed for 1280 px or wider"` and stacks ArtworkViewer above Checks panel; still keyboard-operable at 200% zoom (`NFR-A11Y-03`).
- **Data:** `getVersionDetail`, `getVersionFileUrl`, `submitDecision` (`{ versionId, expectedStatus, idempotencyKey, ... }`); fixtures: `versions.json` (`ver_as102_v2`, `ver_as103_v1`, `ver_as104_v1`, `ver_as105_v1`, `ver_as115_v1`), `decisions.json`.
- **Components:** `AppShell`, `ApprovalReadinessBar`, `ArtworkViewer`, `ScoreDisplay`, `FindingCard`, `ManualCheckChecklist`, `DecisionDialog`, `ShortcutHelpDialog`, `StatusBadge`, `BandBadge`, `ErrorBanner`.
- **Actions:**
  - `Approve` → disabled with exact reason if any effective `FAIL` stands, any `N/A` is unconfirmed, any `manual_check` is unticked, version is `escalated`, or user is preparer (`"You prepared this version"`). When enabled, opens `DecisionDialog` (`approve`, attaches ticked `manual_check` IDs) → `POST /api/versions/:id/decisions`.
  - `Override` → disabled if check is `PASS`/`N/A`, user is preparer, or rule has `overridable: false` (`"Cannot override: cites non-overridable rule"`). Opens `DecisionDialog` (target band, reason ≥ 20 chars, evidence file ≤ 10 MB) → keeps original AI score beside effective band.
  - `Confirm N/A` → opens `DecisionDialog` (optional comment) → clears N/A blocker.
  - `Reject` → allowed even when escalated (`P-03`); requires comment ≥ 10 chars; moves version to `rejected`.
  - `Escalate` → requires comment; sets `escalated = true`, keeps `in_review`.
  - Every decision request sends `{ versionId, expectedStatus, idempotencyKey }`; on `409 STALE_VERSION`, displays reload banner and refreshes version state (`FR-REVIEW-08`).
- **States:** loading · `in_review` · `escalated` (Approve disabled `"Blocked while escalated"`) · preparer self-review (`SEPARATION_OF_DUTIES` disabled controls) · `NOT_OVERRIDABLE` · `STALE_VERSION` · `VALIDATION_FAILED` · non-`in_review` read-only banner.
- **Keyboard and screen reader:** Shortcuts outside text inputs, which the user can turn off in `ShortcutHelpDialog` (choice kept in the browser; WCAG 2.1.4; `AC-REVIEW-10.3`) (`FR-REVIEW-10`): `J`/`K` next/previous finding, `[`/`]` prev/next page, `+`/`-`/`0` zoom, `?` opens `ShortcutHelpDialog`. Selecting a finding scrolls and highlights its region; clicking a region focuses its `FindingCard`. All quotes/captions/claims rendered as plain text (`AC-REVIEW-02.2`).

### SCR-14 Escalation List
- **Route:** `/escalations`
- **Roles:** Campaign `admin`.
- **Use cases:** UC-06 · **FRs:** FR-REVIEW-06 · **Acceptance criteria shown here:** AC-REVIEW-06.1, AC-REVIEW-06.2
- **Purpose:** Lists all `in_review` versions currently escalated for Admin guidance and lets an Admin (≠ preparer) resolve an escalation with a comment.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Escalations (1 open)                                                    │
├─────────────────────────────────────────────────────────────────────────┤
│ AS-105 v1 · Nera Q1 Launch · Escalated by Chi · 2026-12-06 14:20 SGT    │
│ Comment: "Unsure whether sponsor badge on frame 2 needs partner proof." │
│ [ Inspect version ]                          [ Resolve escalation ]     │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Cards stack 1-up with full-width buttons.
- **Data:** `listEscalations()`, `submitDecision(versionId, { kind: 'resolve_escalation', ... })`; fixtures: `versions.json` (`ver_as105_v1`), `decisions.json` (`DEC-004`).
- **Components:** `AppShell`, `StatusBadge`, `BandBadge`, `DecisionDialog` (`resolve_escalation`), `ErrorBanner`.
- **Actions:** `Resolve escalation` → opens `DecisionDialog` (comment required) → `POST /api/versions/:id/decisions` → clears escalation flag and notifies escalating Checker. Disabled with `"You prepared this version"` if Admin is the preparer.
- **States:** loading · empty (`"No open escalations."`) · `SEPARATION_OF_DUTIES` · `STALE_VERSION` · `FORBIDDEN`.
- **Keyboard and screen reader:** Dialog returns focus to `Resolve escalation` or next item after resolution.

### SCR-15 Release List
- **Route:** `/releases`
- **Roles:** Campaign `admin`.
- **Use cases:** UC-07, UC-08, UC-09 · **FRs:** FR-REL-01, FR-REL-02, FR-REL-03, FR-REL-07 · **Acceptance criteria shown here:** AC-REL-01.1, AC-REL-02.1..02.4, AC-REL-03.1..03.3, AC-REL-07.1..07.3
- **Purpose:** Displays `approved` versions with live 7-gate previews, lets eligible Admins release or Admin-reject them, and surfaces blocked release explanations. Below them, a **Released** list (newest first: `REL-…`, asset and version, campaign, released by, time) links each release to `SCR-16`, so a release can be opened again after the release moment (bug report item 2).
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Releases — Approved Versions                                            │
├─────────────────────────────────────────────────────────────────────────┤
│ AS-116 v2 · Nera Q1 Launch · [Approved] · APR-004 by Chi                │
│ Gates: [✓1 Approved][✓2 Latest][✓3 Hash][✓4 Active][✓5 Pack][✓6 Marks][✓7 SoD]│
│                                     [ Reject approved ]  [ Release ]    │
├─────────────────────────────────────────────────────────────────────────┤
│ AS-101 v2 · Nera Q1 Launch · [Approved] [Superseded] · APR-001 by Chi   │
│ Gates: [✓1][✗2 v3 exists; only latest can be released][✓3][✓4][✓5][✓6][✓7]│
│                                     [ Reject approved ]  [ Try release ]│
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Gate badges wrap cleanly in a 2-column grid; actions stack below.
- **Data:** `listReleaseCandidates()`, `listReleases()`, `releaseVersion(versionId, idempotencyKey)`, `submitDecision(versionId, { kind: 'reject', actorRole: 'admin', ... })`; fixtures: `versions.json` (`ver_as101_v2`, `ver_as116_v2`, `ver_as119_v1`), `releases.json`.
- **Components:** `AppShell`, `StatusBadge`, `ReleaseGateChecklist`, `DecisionDialog` (Admin reject ≥ 10 chars), `ConfirmDialog`, `ErrorBanner`.
- **Actions:** `Release` (or `Try release` on blocked/superseded candidates for WF-03/04 testing, disabled only with explanation when Gate 7 separation applies to prevent accidental UI self-release while still verifying server `GATE_BLOCKED`) → `ConfirmDialog` → `POST /api/versions/:id/release` → navigates to `SCR-16` on success, or displays `ErrorBanner` listing every failing gate in plain words (`FR-REL-03`) on `409 GATE_BLOCKED`; `Reject approved` → `DecisionDialog` (`≥ 10 chars` required) → moves version to `rejected`. Disabled with `"You prepared this version"` / `"You approved this version"` where Gate 7 applies.
- **States:** loading · empty (`"No approved versions are waiting for release."`; Released list: `"Nothing released yet."`) · `GATE_BLOCKED` (all 7 gate failure messages) · `SEPARATION_OF_DUTIES` · `VALIDATION_FAILED` (reject comment < 10 chars).
- **Keyboard and screen reader:** `ReleaseGateChecklist` exposes `"Gate 2 blocked: v3 exists; only the latest version can be released"` as plain list text.

### SCR-16 Release Detail — Manifest & Export
- **Route:** `/releases/:releaseId`
- **Roles:** Campaign `admin` and `org_admin`.
- **Use cases:** UC-07 · **FRs:** FR-REL-04, FR-REL-05, FR-REL-06 · **Acceptance criteria shown here:** AC-REL-04.1, AC-REL-05.1, AC-REL-06.1
- **Purpose:** Shows the immutable release manifest (`REL-…`), lock confirmation, and short-lived download links for the three vendor export files.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Release REL-001 · AS-101 v3 · [Released & Locked]                       │
│ Released by: An · 2026-12-06 16:45:00 SGT (2026-12-06T08:45:00Z)        │
├─────────────────────────────────────────────────────────────────────────┤
│ Manifest:                                                               │
│ Campaign: Nera Q1 Launch · Approval: APR-002 (Chi)                      │
│ SHA-256: 4a8d91...e02b (Matches R2 & Version)                           │
│ Packs: NF-PACK-SG-PRINT@1.0.1 · Bands: 01 PASS, 02 PASS, 03 PASS        │
│ Model: gemini-3.5-flash-lite · Prompt: v2026-12-06.1                         │
├─────────────────────────────────────────────────────────────────────────┤
│ Export Package (3 files · 5-min signed links):                          │
│ 1. [ Download released file ]  (Standee) banners.pdf                    │
│ 2. [ Download manifest JSON ]  REL-001-manifest.json                    │
│ 3. [ Download HTML summary ]   REL-001-summary.html                     │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Manifest key-value pairs stack 1-column; SHA-256 wraps cleanly in `break-all` monospace.
- **Data:** `getReleaseDetail(releaseId)`; fixtures: `releases.json` (`REL-001`).
- **Components:** `AppShell`, `StatusBadge`, `BandBadge`, `ErrorBanner`.
- **Actions:** Three download buttons fetch 5-min user+version-bound Worker download URLs (`Content-Disposition: attachment`).
- **States:** loading · `NOT_FOUND` · `FORBIDDEN`.
- **Keyboard and screen reader:** Manifest rendered as semantic `<dl>`; timestamps display both SGT and UTC labels.

### SCR-17 Version History
- **Route:** `/campaigns/:campaignId/assets/:assetId/versions/:versionId/history`
- **Roles:** Campaign members and `org_admin`; `denied` and `blocked` rows are visible **only** to `admin` and `org_admin` (`FR-HIST-02`, `P-15`).
- **Use cases:** UC-13 · **FRs:** FR-HIST-01, FR-HIST-02 · **Acceptance criteria shown here:** AC-HIST-01.3, AC-HIST-02.1, AC-HIST-02.2, AC-HIST-02.3
- **Purpose:** Shows an append-only, chronological audit timeline for one version in Singapore time (`SGT`), plus a print-ready audit summary (`ADR-053`).
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ History — AS-101 v3 · SHA-256: 4a8d...e02b      [ Print audit summary ] │
│ Timezone: Singapore Time (SGT, UTC+8)                                   │
├─────────────────────────────────────────────────────────────────────────┤
│ 2026-12-06 16:45:00 SGT · An (Admin) · RELEASE [OK] · REL-001           │
│ 2026-12-06 16:10:00 SGT · Chi (Checker) · APPROVE [OK] · APR-002        │
│ 2026-12-06 15:42:00 SGT · System · RUN_SUCCEEDED · RUN-0009 · Pack @1.0.1│
│ 2026-12-06 15:40:00 SGT · Mai (Maker) · SUBMIT [OK]                     │
│ 2026-12-06 15:32:00 SGT · Mai (Maker) · UPLOAD [OK] · SHA 4a8d...e02b   │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Timeline cards stack vertically; print view triggers `@media print` clean layout hiding app chrome.
- **Data:** `listVersionHistory(versionId)`; fixtures: `audit-events.json` (`AS-101 v3`, `AS-104 v1` including `denied` row for Admin).
- **Components:** `AppShell`, `HistoryTimeline`, `StatusBadge`, `ErrorBanner`.
- **Actions:** `Print audit summary` → triggers `window.print()` with `@media print` rules hiding sidebar/nav (`AC-HIST-02.3`).
- **States:** loading · empty · non-admin view (denied/blocked rows excluded) · admin view (denied/blocked rows labelled `[DENIED]` / `[BLOCKED]` with reason and `requestId`).
- **Keyboard and screen reader:** Timeline uses semantic `<ol>`; every row includes explicit `SGT` suffix.

### SCR-18 Campaign Activity
- **Route:** `/campaigns/:campaignId/activity`
- **Roles:** Campaign `admin` and `org_admin`.
- **Use cases:** UC-13 · **FRs:** FR-HIST-03 · **Acceptance criteria shown here:** AC-HIST-03.1
- **Purpose:** Lets Admins and org admins search and filter the full campaign audit trail (including `denied` and `blocked` attempts), newest first.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Nera Q1 Launch — Campaign Activity                                      │
│ Filters: Actor [All▾] Action [All▾] Outcome [denied▾] Asset [All▾]      │
│          From [2026-12-01] To [2026-12-07]              [ Apply ]       │
├─────────────────────────────────────────────────────────────────────────┤
│ Time (SGT)        │ Actor │ Action   │ Outcome │ Target    │ Reason     │
│ 2026-12-06 11:15  │ Dung  │ APPROVE  │ DENIED  │ AS-104 v1 │ Preparer   │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Filter bar stacks; table scrolls horizontally.
- **Data:** `listCampaignActivity(campaignId, filters)`; fixtures: `audit-events.json` (35+ rows across campaigns).
- **Components:** `AppShell`, `StatusBadge`, `@tanstack/react-table`, `ErrorBanner`.
- **Actions:** Filter form → `GET /api/campaigns/:id/activity`; pagination controls (`Previous` / `Next`).
- **States:** loading · empty (`"No activity events match your filters."`) · `FORBIDDEN` (Maker/Checker).
- **Keyboard and screen reader:** Filter inputs paired with `<label>`; pagination announces `"Page 1 of N"`.

### SCR-19 Notifications
- **Route:** `/notifications`
- **Roles:** All signed-in users (shows user's own notifications).
- **Use cases:** UC-05, UC-06, UC-07 · **FRs:** FR-NOTIF-01 · **Acceptance criteria shown here:** AC-NOTIF-01.1, AC-NOTIF-01.2
- **Purpose:** Lists all in-app workflow notifications across all 8 event types, marks them read on open, and links directly to the target version.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Notifications (4 unread)                                                │
├─────────────────────────────────────────────────────────────────────────┤
│ ● [Unread] AS-101 v3 released (REL-001) · 2026-12-06 16:45 SGT · Email✓ │
│ ● [Unread] AS-101 v2 approval superseded by v3 · 2026-12-06 15:32 SGT   │
│ ○ [Read]   AS-105 v1 escalated by Chi · 2026-12-06 14:20 SGT · Email✓   │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Single-column list with tap-friendly 44 px rows.
- **Data:** `listNotifications()`, `markNotificationRead(id)`; fixtures: `notifications.json` (all 8 event kinds).
- **Components:** `AppShell`, `StatusBadge`, `ErrorBanner`.
- **Actions:** Click notification → `POST /api/notifications/:id/read` (decrements `NotificationBell` count by 1) → navigates to target version/release.
- **States:** loading · empty (`"You have no notifications yet."`).
- **Keyboard and screen reader:** Unread state indicated by both text `"Unread"` and bold font weight, not dot colour alone.

### SCR-20 Guidelines Library & Upload
- **Route:** `/admin/guidelines`
- **Roles:** `org_admin` only.
- **Use cases:** UC-10 · **FRs:** FR-RULE-01, FR-RULE-02, FR-RULE-03 · **Acceptance criteria shown here:** AC-RULE-01.1, AC-RULE-02.1, AC-RULE-03.1
- **Purpose:** Lets org admins upload brand/regulatory guideline PDFs (≤ 50 MB, ≤ 200 pages), extract page text via `pdfjs-dist` in the browser, run template or model extraction, and inspect ingestion status.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Guidelines Library                                  [ + Upload guideline]│
├─────────────────────────────────────────────────────────────────────────┤
│ Code   │ Title                    │ Ver  │ Kind  │ Lang │ Status        │
│ NF-BG  │ Nera Finance Guidelines  │ v1.0 │ brand │ vi   │ [Approved] 68 │
│ FSG-03 │ MAS Digital Advertising  │ 2025 │ reg   │ en   │ [Approved] 5  │
│ SG-WLT │ Wealth Supp. Guidelines  │ v0.9 │ brand │ en   │ [In review] 4 │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Upload modal fills width; table scrolls horizontally.
- **Data:** `listGuidelines()`, `uploadGuideline(...)`; fixtures: `guidelines.json`.
- **Components:** `AppShell`, `StatusBadge`, `ErrorBanner`.
- **Actions:** `Upload guideline` → validates PDF ≤ 50 MB / ≤ 200 pages, extracts page texts in browser via `pdfjs-dist`, runs NF-BG template parser if matched (`ADR-036`) or queues model extraction (`FR-RULE-03`) → `POST /api/admin/guidelines`; click row → `SCR-21`.
- **States:** loading · extracting (`pending`/`extracting`) · `in_review` · `approved` · `failed` · `FILE_TOO_LARGE` (> 50 MB) · `TOO_MANY_PAGES` (> 200 pages) · `FORBIDDEN`.
- **Keyboard and screen reader:** Extraction progress announced politely; table rows link via code/title.

### SCR-21 Rule Review
- **Route:** `/admin/guidelines/:guidelineId/rules`
- **Roles:** `org_admin` only.
- **Use cases:** UC-10 · **FRs:** FR-RULE-04 · **Acceptance criteria shown here:** AC-RULE-04.1, AC-RULE-04.2
- **Purpose:** Displays each extracted guideline rule beside its source PDF page so an org admin can verify text, classify applicability/severity/manual flags, and approve or retire rules.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ NF-BG v1.0 — Rule Review (68 rules) · Layout ≥ 1280 px                  │
├───────────────────────────────────┬─────────────────────────────────────┤
│ Source PDF Page 13 (left 45%)     │ Rule Editor (right 55%)             │
│                                   │ NF-LG-09 · Kiểm tra logo bên thứ ba │
│  [pdfjs-dist rendered page 13]    │ ⚠ Text mismatch flag: None          │
│                                   │ Standard text (Vietnamese NFC):     │
│                                   │ [Kiểm từng trang và khung liên quan]│
│                                   │ Check: [logo▾] Applies: [asset▾]    │
│                                   │ Channels: [x]social [x]web [x]print │
│                                   │ Severity: [blocking▾]               │
│                                   │ [x] Overridable  [ ] Needs manual   │
│                                   │ [ Save draft ]   [ Approve rule ]   │
└───────────────────────────────────┴─────────────────────────────────────┘
```
  *Narrow (<1280 px):* Shows advisory banner; PDF page viewer stacks above rule form.
- **Data:** `listGuidelineRules(guidelineId)`, `updateRuleDraft(ruleId, input)`, `approveRule(ruleId, input)`, `retireRule(ruleId)`; fixtures: `guidelines.json`, `rules.json` (includes `draft` rule with mismatch flag).
- **Components:** `AppShell`, `ArtworkViewer` (PDF page preview), `StatusBadge`, `ErrorBanner`.
- **Actions:** Select rule in sidebar → renders matching PDF page; `Save draft` → `PATCH /api/admin/rules/:id`; `Approve rule` → `POST /api/admin/rules/:id/approve` (freezes `standardText` via DB trigger); `Retire rule` → `POST /api/admin/rules/:id/retire` (excludes from future packs only).
- **States:** loading · `draft` (editable) · `approved` (`standardText` read-only with lock note) · `retired` · mismatch flagged (`"Standard text does not match extracted PDF page text — verify before approving"`).
- **Keyboard and screen reader:** Vietnamese NFC text preserved cleanly (`NFR-COMP-03`); rule list navigation via arrow/Tab keys.

### SCR-22 Rule Packs
- **Route:** `/admin/rule-packs`
- **Roles:** `org_admin` only.
- **Use cases:** UC-10, UC-15 · **FRs:** FR-RULE-05, FR-RULE-06 · **Acceptance criteria shown here:** AC-RULE-05.1, AC-RULE-05.2, AC-RULE-06.1
- **Purpose:** Lets org admins assemble approved asset rules and MAS passages into versioned immutable rule packs, publish them, or revoke flawed packs with a reason.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Rule Packs                                           [ + New rule pack ]│
├─────────────────────────────────────────────────────────────────────────┤
│ Code                 │ Ver   │ Channels       │ Rules │ Status          │
│ NF-PACK-SG-DIGITAL   │ 1.0.0 │ social,web,eml │ 14    │ [Published]     │
│ NF-PACK-SG-PRINT     │ 1.0.1 │ print,event    │ 12    │ [Published]     │
│ NF-PACK-SG-PRINT     │ 1.0.0 │ print,event    │ 11    │ [Revoked]       │
│   Revoke reason: "Missing NF-CH-09 bleed rule on print brochures"       │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Table wraps horizontally; pack editor drawer fills screen.
- **Data:** `listRulePacks()`, `publishRulePack(input)`, `revokeRulePack(packId, reason)`; fixtures: `rule-packs.json`.
- **Components:** `AppShell`, `StatusBadge`, `ConfirmDialog`, `ErrorBanner`.
- **Actions:** `Publish` → `ConfirmDialog` (warns pack becomes immutable) → `POST /api/admin/rule-packs`; adding a `draft` rule is blocked (`VALIDATION_FAILED`); `Revoke` → `ConfirmDialog` with required reason → `POST /api/admin/rule-packs/:id/revoke` (blocks new submits & Gate 5 releases for that pack).
- **States:** loading · `draft` · `published` (read-only rule list) · `revoked` (shows revoke reason) · `VALIDATION_FAILED`.
- **Keyboard and screen reader:** Rule picker checkboxes grouped by `checkType` (`logo`, `brand`, `mas`) inside `<fieldset>`.

### SCR-23 Override-Rate Analytics
- **Route:** `/analytics/overrides`
- **Roles:** Campaign `admin` and `org_admin`.
- **Use cases:** UC-16 · **FRs:** FR-REVIEW-09 · **Acceptance criteria shown here:** AC-REVIEW-09.1, AC-REVIEW-09.2
- **Purpose:** Tracks human override rates by check, prompt version, and pack version so Admins can spot AI prompt drift or Checker rubber-stamping.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Override-Rate Analytics                                                 │
│ Filters: Campaign [Nera Q1 Launch▾]  Period [Last 30 days▾]              │
├─────────────────────────────────────────────────────────────────────────┤
│ Check / Prompt / Pack          │ Reviewed │ Overrides │ Rate            │
│ Check 01 · p2 · DIGITAL@1.0.0  │ 10       │ 3         │ 30.0% [███░░░░] │
│ Check 02 · p2 · DIGITAL@1.0.0  │ 10       │ 1         │ 10.0% [█░░░░░░] │
│ Check 03 · p2 · DIGITAL@1.0.0  │ 9        │ 0         │  0.0% [░░░░░░░] │
├─────────────────────────────────────────────────────────────────────────┤
│ Most Overridden Rules:                                                  │
│ • NF-LG-09 (3 overrides) → [DEC-002 (AS-103 v1)] [DEC-009] [DEC-011]    │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Table scrolls horizontally; top overridden rules stack cleanly.
- **Data:** `getOverrideRateAnalytics(filters)`; fixtures: `decisions.json`, `results.json` (`Check 01 / p2` showing `30.0%` = 3/10 per `AC-REVIEW-09.1`).
- **Components:** `AppShell`, `@tanstack/react-table`, `ErrorBanner` (CSS percentage bars paired with numeric `30.0%` text; zero chart JS per `ADR-046`).
- **Actions:** Change campaign/period filters → refreshes table; click decision link (`DEC-002`) → navigates to target version on `SCR-10` / `SCR-17`.
- **States:** loading · empty (`"No reviewed decisions in this period."`) · `FORBIDDEN` (Maker/Checker without Admin).
- **Keyboard and screen reader:** Percentage bars are `aria-hidden="true"` decorative indicators beside exact `<td>30.0%</td>` text cells.

### SCR-24 AI Usage & System Health
- **Route:** `/admin/ai-usage`
- **Roles:** `org_admin` only.
- **Use cases:** UC-14 · **FRs:** FR-OPS-01, FR-OPS-03, FR-SCORE-11 · **Acceptance criteria shown here:** AC-OPS-01.1, AC-OPS-01.2, AC-OPS-03.1
- **Purpose:** Shows daily AI calls against the free-tier cap, failure counts by run error code, average/p95 scoring latency, a 7-day table, and a manual deep-health warm-up check.
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ AI Usage & System Health                   [ Run deep health check ]    │
├─────────────────────────────────────────────────────────────────────────┤
│ Today (2026-12-07 UTC): 150 / 150 calls (100% — Daily cap reached)      │
│ [████████████████████████████████████████]                              │
│ Latency: Avg 38.4 s · p95 54.2 s  | Failures: quota_reached (2), timeout (1)│
├─────────────────────────────────────────────────────────────────────────┤
│ Last 7 Days:                                                            │
│ Date       │ Provider │ Calls │ Cap │ Failures │ Avg (s) │ p95 (s)      │
│ 2026-12-07 │ gemini   │ 150   │ 150 │ 3        │ 38.4    │ 54.2         │
│ 2026-12-06 │ gemini   │ 42    │ 150 │ 2        │ 34.1    │ 49.0         │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Summary cards stack 1-up; 7-day table scrolls horizontally.
- **Data:** `getAiUsageStatus()`, `runDeepHealthCheck()`; fixtures: `ai-usage.json` (7 days including `150/150` cap reached day).
- **Components:** `AppShell`, `StatusBadge`, `ErrorBanner`.
- **Actions:** `Run deep health check` → calls `GET /api/health/deep` (explicit manual click only, never polled on a timer per `ADR-035`) → displays DB, R2, and LLM provider timings.
- **States:** loading · normal · quota reached banner (`"Daily AI quota reached (150/150). New submissions fail with quota_reached until reset or provider switch."`) · `FORBIDDEN`.
- **Keyboard and screen reader:** Usage meter uses `role="progressbar"` with `aria-valuenow`, `aria-valuemax`, and `aria-valuetext`.

### SCR-25 Users & Password-Reset Links
- **Route:** `/admin/users`
- **Roles:** `org_admin` only.
- **Use cases:** UC-11 · **FRs:** FR-AUTH-04 · **Acceptance criteria shown here:** AC-AUTH-04.1
- **Purpose:** Lists platform users and lets an org admin issue a single-use 24-hour password reset link (shown to copy and emailed).
- **Wireframe:**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Users & Password Resets                                                 │
├─────────────────────────────────────────────────────────────────────────┤
│ Name       │ Email              │ Org role  │ Actions                   │
│ Mai Lee    │ mai@example.com    │ member    │ [ Issue reset link ]      │
│ Olivia Tan │ olivia@example.com │ org_admin │ [ Issue reset link ]      │
├─────────────────────────────────────────────────────────────────────────┤
│ Generated Reset Link (valid 24 hours, single use):                      │
│ ┌───────────────────────────────────────────────────────┬────────────┐  │
│ │ https://bca.example.workers.dev/reset-password/rst_.. │ [Copy link]│  │
│ └───────────────────────────────────────────────────────┴────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Table scrolls horizontally; copyable link stacks below.
- **Data:** `listUsers()`, `issuePasswordResetLink(userId)`; fixtures: `users.json`, `password-resets.json`.
- **Components:** `AppShell`, `CopyableLinkField`, `ConfirmDialog`, `ErrorBanner`.
- **Actions:** `Issue reset link` → `ConfirmDialog` → `POST /api/admin/users/:id/reset-link` → renders `CopyableLinkField` with 24 h expiry and email status.
- **States:** loading · `FORBIDDEN` · email failed warning (link remains valid and copyable per `P-04`/`ADR-042`).
- **Keyboard and screen reader:** `CopyableLinkField` receives focus after link generation so keyboard users can copy immediately.

### SCR-26 Error States — Not Found · Forbidden · Unexpected Error
- **Route:** `/404`, `/403`, `/error` (or fallback route).
- **Roles:** Any signed-in or unauthenticated user.
- **Use cases:** UC-12 · **FRs:** FR-ROLE-03, FR-OPS-02, FR-ASSET-06 · **Acceptance criteria shown here:** AC-ASSET-06.2, AC-ROLE-03.1, AC-OPS-02.1
- **Purpose:** Renders safe, non-leaking error guidance (`404` non-member/missing ID, `403` missing role, `500` unexpected error with `requestId`).
- **Wireframe:**
```text
┌──────────────────────────────────────────────────────────┐
│  404 — Page or resource not found                        │
│  We could not find that item, or you do not have access  │
│  to its campaign.                                        │
│  Request ID: req_01JEG8X9M2K4                            │
│  [ Go to Home ]                                          │
└──────────────────────────────────────────────────────────┘
```
  *Narrow (375 px):* Centered card with `16px` padding.
- **Data:** Route state `{ statusCode, code, requestId }`; fixtures: `audit-events.json` (`req_...`).
- **Components:** `AppShell` (if signed in), `ErrorBanner`.
- **Actions:** `Go to Home` → `/`; `Reload page` on transient `500`.
- **States:** `NOT_FOUND` (404, reveals no existence of foreign campaign resources) · `FORBIDDEN` (403) · `INTERNAL` (500 with `requestId`).
- **Keyboard and screen reader:** Page `<h1>` receives focus on route transition; `requestId` is selectable monospace text.

---

## 6.5 Copy Deck

All UI text that is not dynamic domain data lives here. Components import keys from this deck and never embed inline prose.

### 6.5.1 API Error Codes (`SRS.md` §1.5)

| Error code | HTTP | Plain-language message & next step (shown in `ErrorBanner`) |
|---|---|---|
| `VALIDATION_FAILED` | 400 | Check the highlighted fields and correct any missing or invalid values, then try again. |
| `FILE_TYPE` | 415 | This file is not a PNG, JPG or PDF, or its name does not match its contents. Upload a PNG, JPG or PDF file with the matching extension. |
| `FILE_TOO_LARGE` | 413 | File exceeds the size limit for this upload (20 MB for assets, 10 MB for evidence, 5 MB for marks, 50 MB for guidelines). |
| `TOO_MANY_PAGES` | 400 | This PDF exceeds the page limit (20 pages for assets, 200 pages for guidelines). Split or trim the document and re-upload. |
| `HASH_MISMATCH` | 400 | File integrity verification failed during upload. Select the file again and retry the upload. |
| `VERSION_IN_FLIGHT` | 409 | A version of this asset is already in draft, scoring, or review. Wait for it to settle or discard the draft first. |
| `CAMPAIGN_INACTIVE` | 409 | This campaign is locked or archived. Uploads, submissions, and releases are paused until an Admin unlocks it. |
| `NO_PACK_FOR_CHANNEL` | 409 | No published rule pack is mapped to this channel yet. Ask a campaign Admin to map a pack in Campaign Settings. |
| `INVALID_TRANSITION` | 409 | This action is not available for the version's current status. Refresh the page to see the latest state. |
| `STALE_VERSION` | 409 | Someone updated this version after your screen loaded. Reload to inspect the latest decisions before acting. |
| `NOT_OVERRIDABLE` | 409 | This check cites a non-overridable rule. Reject the version or escalate to a campaign Admin instead. |
| `GATE_BLOCKED` | 409 | Release was blocked because one or more release gates failed. Review the gate details below and resolve them before retrying. |
| `SEPARATION_OF_DUTIES` | 403 | Separation of duties prevents you from deciding on a version you prepared or releasing a version you prepared or approved. |
| `FORBIDDEN` | 403 | Your role does not permit this action. Contact a campaign Admin or org admin if you need access. |
| `NOT_FOUND` | 404 | We could not find this item, or you are not a member of its campaign. |
| `RATE_LIMITED` | 429 | Too many attempts in a short time. Wait a few minutes (15 minutes after repeated sign-in failures) and try again. |
| `INTERNAL` | 500 | Something went wrong on our side. No changes were saved. Retry, or share the Request ID with your team. |

### 6.5.2 Run Error Codes (`SRS.md` §1.5)

| Run `error_code` | Plain message shown on `SCR-10` |
|---|---|
| `timeout` | AI service did not answer within the time limit. Press Retry to run this check again. |
| `rate_limited` | AI service rate limit reached during scoring. Wait briefly and press Retry. |
| `provider_error` | AI service returned a temporary error. Press Retry when the service recovers. |
| `invalid_output` | AI output did not match the required format after retry. Press Retry to run this check again. |
| `upload_failed` | Could not transfer the file to the AI scoring service. Press Retry. |
| `file_mismatch` | The stored file does not match the file that was uploaded. Upload the file again as a new version. |
| `blocked` | AI could not assess this asset due to a safety refusal. Inspect the file or reject if unreadable. |
| `quota_reached` | Daily AI quota reached. Wait for the daily reset or ask an org admin to switch provider, then press Retry. |

### 6.5.3 Mandatory Verbatim Notices & Release Gate Failure Messages

- **Upload Data Notice (`FR-ASSET-01`, `ADR-022`, `SCR-08`):**
  > `Only fictional or public material. Files are sent to a third-party AI service whose free tier may use them to improve its products.`
- **MAS FSG-03 Print/Event Scope Note (`FR-SCORE-01`, `ADR-039`, `SCR-10`, `SCR-13`):**
  > `FSG-03 formally covers digital media; applied to all channels by client decision.`
- **Release Gate Plain-Word Failure Messages (`FR-REL-02`, `FR-REL-03`, `SCR-15`):**
  - Gate 1: `"Version is not in Approved status."`
  - Gate 2: `"v{latestNo} exists; only the latest version can be released."`
  - Gate 3: `"Stored file checksum does not match the upload hash."`
  - Gate 4, campaign ended: `"Campaign ended on {endDateSGT} (Singapore time)."`
  - Gate 4, campaign locked or archived: `"Campaign is {status}; only an active campaign can release."`, followed by `"It ended on {endDateSGT} (Singapore time)."` when it has also ended
  - Gate 5: `"Rule pack {packCode}@{packVersion} was revoked after scoring."`
  - Gate 6: `"Allowed mark '{markLabel}' expired on {validUntilSGT}."`
  - Gate 7: `"Separation of duties: you prepared or approved this version."`

### 6.5.4 Empty States & Irreversible Confirmations

| Context | Copy |
|---|---|
| Empty campaigns (`SCR-04`) | `You are not assigned to any campaigns yet. Ask your campaign Admin for an invitation.` |
| Empty assets (`SCR-05`) | `No assets yet. Create the first asset to upload v1.` |
| Empty review queue (`SCR-12`) | `No versions are waiting for your review right now.` |
| Empty escalations (`SCR-14`) | `No open escalations.` |
| Empty releases (`SCR-15`) | `No approved versions are waiting for release.` |
| Empty notifications (`SCR-19`) | `You have no notifications yet.` |
| Confirm Submit (`SCR-09`) | `Submit {assetId} v{versionNo} for AI scoring? The submission record and claim register will be locked.` |
| Confirm Discard (`SCR-09`) | `Discard draft {assetId} v{versionNo}? This draft cannot be restored, and it will remain in version history.` |
| Confirm Approve (`SCR-13`) | `Approve {assetId} v{versionNo}? Confirm that all manual checks are verified and no blocking issues remain.` |
| Confirm Checker Reject (`SCR-13`) | `Reject {assetId} v{versionNo}? This version is final; the Maker will need to upload a new version.` |
| Confirm Admin Reject (`SCR-15`) | `Reject approved version {assetId} v{versionNo}? It cannot be released and the Maker will be notified.` |
| Confirm Release (`SCR-15`) | `Release {assetId} v{versionNo}? Release locks this version permanently and generates the print vendor manifest.` |
| Confirm Revoke Pack (`SCR-22`) | `Revoke {packCode}@{version}? New submissions on mapped channels and releases of versions scored with this pack will be blocked.` |
| Confirm Archive Campaign (`SCR-06`) | `Archive {campaignName}? Archived campaigns are read-only and cannot be reopened.` |

### 6.5.5 Notifications & Email Subjects (`FR-NOTIF-01`, `FR-NOTIF-02`, `P-14`)

| Event (`FR-NOTIF-01`) | In-app notification text | Email subject (`FR-NOTIF-02`; zero artwork/claim text) |
|---|---|---|
| Version scored (`in_review`) | `{assetId} v{versionNo} finished scoring ({overallBand}) and is ready for review.` | In-app only (`P-14`) |
| Scoring failed | `{assetId} v{versionNo} failed AI scoring ({errorSummary}). Review and retry.` | In-app only (`P-14`) |
| Rejected by Checker | `{assetId} v{versionNo} was rejected by {actorName}: "{shortReason}"` | `[Brand Compliance AI] Action required: {assetId} v{versionNo} rejected` |
| Rejected by Admin | `{assetId} v{versionNo} (previously approved) was rejected by Admin {actorName}: "{shortReason}"` | `[Brand Compliance AI] Action required: {assetId} v{versionNo} rejected by Admin` |
| Escalated | `{assetId} v{versionNo} was escalated by {actorName} for Admin review.` | `[Brand Compliance AI] Escalation on {assetId} v{versionNo}` |
| Escalation resolved | `Escalation on {assetId} v{versionNo} was resolved by {actorName}.` | In-app only (`P-14`) |
| Approved | `{assetId} v{versionNo} was approved by {actorName} ({approvalId}) and is ready for release.` | In-app only (`P-14`) |
| Approval superseded (`ADR-043`) | `Approved {assetId} v{prevNo} was superseded by new upload v{newNo}.` | In-app only (`P-14`) |
| Released | `{assetId} v{versionNo} was released ({releaseId}) by {actorName}. Export is ready.` | `[Brand Compliance AI] Released: {assetId} v{versionNo} ({releaseId})` |
| Invitation created (`FR-AUTH-02`) | — (emailed + copyable link) | `[Brand Compliance AI] Invitation to join {campaignName}` |
| Password reset (`FR-AUTH-04`) | — (emailed + copyable link) | `[Brand Compliance AI] Password reset link` |

---

## 6.6 Data-Access Layer

Pages call ONLY these typed methods on `DataAccessClient` (`fixtures/data-access.ts`). **Since Stage 5 the authoritative route list is `packages/contracts/src/routes/` and the generated `packages/contracts/openapi.json`;** this table is kept for orientation. Files are sent as raw bytes for asset versions (headers `X-File-Name`, `X-File-Sha256`, `X-Page-Count`) and as `multipart/form-data` (`meta` JSON + `file`) for claim sources, override evidence, allowed marks and guidelines; `Idempotency-Key` is a header. In the Stage 5 prototype they read from `fixtures/data/*.json`; in production they call the Hono REST endpoints (`Architecture.md` §3, §9).

| Function | Input | Output (Schema Type) | Fixture File(s) | Target API Route |
|---|---|---|---|---|
| `getSession` | `—` | `SessionUser \| null` | `users.json`, `memberships.json` | `GET /api/me` |
| `signIn` | `{ email, password }` | `SessionUser` | `users.json`, `memberships.json` | `POST /api/auth/sign-in/email` (Better Auth), then `GET /api/me` |
| `signOut` | `—` | `void` | `—` | `POST /api/auth/sign-out` |
| `getInvitation` | `token: string` | `Invitation` | `invitations.json` | `GET /api/invitations/:token` |
| `acceptInvitation` | `{ token, displayName, password }` | `SessionUser` | `invitations.json`, `users.json`, `memberships.json` | `POST /api/invitations/:token/accept` |
| `validateResetToken` | `token: string` | `{ valid, emailMasked, expiresAt }` | `password-resets.json` | `GET /api/password-resets/:token` |
| `resetPassword` | `{ token, password }` | `void` | `password-resets.json` | `POST /api/password-resets/:token/confirm` |
| `listCampaigns` | `—` | `Campaign[]` | `campaigns.json`, `memberships.json` | `GET /api/campaigns` |
| `createCampaign` | `CreateCampaignInput` | `Campaign` | `campaigns.json` | `POST /api/campaigns` |
| `getCampaignOverview` | `campaignId, filters?` | `CampaignOverviewResponse` | `campaigns.json`, `assets.json`, `versions.json` | `GET /api/campaigns/:campaignId` |
| `updateCampaign` | `campaignId, UpdateCampaignInput` | `Campaign` | `campaigns.json` | `PATCH /api/campaigns/:campaignId` |
| `listCampaignMembers` | `campaignId` | `CampaignMember[]` | `memberships.json`, `users.json` | `GET /api/campaigns/:campaignId/members` |
| `inviteMember` | `campaignId, InviteMemberInput` | `{ invitation, inviteUrl }` | `invitations.json` | `POST /api/campaigns/:campaignId/invitations` |
| `updateMemberRoles` | `campaignId, userId, roles` | `CampaignMember` | `memberships.json` | `PUT /api/campaigns/:campaignId/members/:userId/roles` |
| `listCampaignPacks` | `campaignId` | `CampaignPackMapping[]` | `campaign-packs.json`, `rule-packs.json` | `GET /api/campaigns/:campaignId/packs` |
| `setCampaignPack` | `campaignId, channel, packId` | `CampaignPackMapping` | `campaign-packs.json` | `PUT /api/campaigns/:campaignId/packs/:channel` |
| `listAllowedMarks` | `campaignId` | `AllowedMark[]` | `allowed-marks.json` | `GET /api/campaigns/:campaignId/marks` |
| `createAllowedMark` | `campaignId, CreateMarkInput` | `AllowedMark` | `allowed-marks.json` | `POST /api/campaigns/:campaignId/marks` |
| `endAllowedMark` | `campaignId, markId, validUntil` | `AllowedMark` | `allowed-marks.json` | `PATCH /api/campaigns/:campaignId/marks/:markId` |
| `createAsset` | `campaignId, { name }` | `Asset` | `assets.json` | `POST /api/campaigns/:campaignId/assets` |
| `getAssetWithVersions` | `campaignId, assetId` | `AssetWithVersionsResponse` | `assets.json`, `versions.json`, `campaigns.json` | `GET /api/campaigns/:campaignId/assets/:assetId` |
| `uploadVersion` | `assetId, UploadVersionInput` | `AssetVersion` | `versions.json` | `POST /api/assets/:assetId/versions` |
| `getVersionDetail` | `versionId` | `VersionDetailResponse` | `versions.json`, `claims.json`, `runs.json`, `results.json`, `findings.json`, `decisions.json` | `GET /api/versions/:versionId` |
| `getVersionFileUrl` | `versionId, kind?` | `{ url, expiresAt }` | `versions.json` | `GET /api/versions/:versionId/file-url` |
| `updateSubmissionRecord` | `versionId, UpdateRecordInput` | `AssetVersion` | `versions.json` | `PATCH /api/versions/:versionId/record` |
| `addClaim` | `versionId, CreateClaimInput` | `Claim` | `claims.json` | `POST /api/versions/:versionId/claims` |
| `updateClaim` | `versionId, claimId, UpdateClaimInput` | `Claim` | `claims.json` | `PATCH /api/versions/:versionId/claims/:claimId` |
| `deleteClaim` | `versionId, claimId` | `void` | `claims.json` | `DELETE /api/versions/:versionId/claims/:claimId` |
| `submitVersion` | `versionId, idempotencyKey, measurements?` | `AssetVersion` | `versions.json`, `runs.json` | `POST /api/versions/:versionId/submit` |
| `discardDraft` | `versionId, reason?` | `AssetVersion` | `versions.json` | `POST /api/versions/:versionId/discard` |
| `getScoringProgress` | `versionId` | `ScoringProgressResponse` | `versions.json`, `runs.json` | `GET /api/versions/:versionId/progress` |
| `retryScoring` | `versionId` | `AssetVersion` | `versions.json`, `runs.json` | `POST /api/versions/:versionId/retry` |
| `getVersionComparison` | `versionId` | `VersionComparisonResponse` | `versions.json`, `claims.json`, `results.json`, `findings.json` | `GET /api/versions/:versionId/compare` |
| `listReviewQueue` | `filters?` | `ReviewQueueItem[]` | `versions.json`, `assets.json`, `campaigns.json`, `results.json` | `GET /api/review-queue` |
| `submitDecision` | `versionId, SubmitDecisionInput` | `Decision` | `decisions.json`, `versions.json` | `POST /api/versions/:versionId/decisions` |
| `listEscalations` | `—` | `EscalationItem[]` | `versions.json`, `decisions.json` | `GET /api/escalations` |
| `listReleaseCandidates` | `—` | `ReleaseCandidateItem[]` | `versions.json`, `releases.json`, `campaigns.json`, `rule-packs.json`, `allowed-marks.json` | `GET /api/releases/candidates` |
| `releaseVersion` | `versionId, idempotencyKey` | `ReleaseRecord` | `releases.json`, `versions.json` | `POST /api/versions/:versionId/release` |
| `getReleaseDetail` | `releaseId` | `ReleaseRecord` | `releases.json` | `GET /api/releases/:releaseId` |
| `listVersionHistory` | `versionId` | `AuditEvent[]` | `audit-events.json` | `GET /api/versions/:versionId/history` |
| `listCampaignActivity` | `campaignId, filters?` | `PagedAuditEventsResponse` | `audit-events.json` | `GET /api/campaigns/:campaignId/activity` |
| `listNotifications` | `—` | `{ items, unreadCount }` | `notifications.json` | `GET /api/notifications` |
| `markNotificationRead` | `notificationId` | `Notification` | `notifications.json` | `POST /api/notifications/:notificationId/read` |
| `listGuidelines` | `—` | `Guideline[]` | `guidelines.json` | `GET /api/admin/guidelines` |
| `uploadGuideline` | `UploadGuidelineInput` | `Guideline` | `guidelines.json` | `POST /api/admin/guidelines` |
| `listGuidelineRules` | `guidelineId` | `{ guideline, rules }` | `guidelines.json`, `rules.json` | `GET /api/admin/guidelines/:guidelineId/rules` |
| `updateRuleDraft` | `ruleId, UpdateRuleDraftInput` | `Rule` | `rules.json` | `PATCH /api/admin/rules/:ruleId` |
| `approveRule` | `ruleId, ApproveRuleInput` | `Rule` | `rules.json` | `POST /api/admin/rules/:ruleId/approve` |
| `retireRule` | `ruleId` | `Rule` | `rules.json` | `POST /api/admin/rules/:ruleId/retire` |
| `listRulePacks` | `—` | `RulePack[]` | `rule-packs.json` | `GET /api/admin/rule-packs` |
| `publishRulePack` | `PublishPackInput` | `RulePack` | `rule-packs.json` | `POST /api/admin/rule-packs` |
| `revokeRulePack` | `packId, reason` | `RulePack` | `rule-packs.json` | `POST /api/admin/rule-packs/:packId/revoke` |
| `getOverrideRateAnalytics` | `filters?` | `OverrideRateAnalyticsResponse` | `decisions.json`, `results.json`, `rules.json` | `GET /api/analytics/overrides` |
| `getAiUsageStatus` | `—` | `AiUsageStatusResponse` | `ai-usage.json` | `GET /api/admin/ai-usage` |
| `runDeepHealthCheck` | `—` | `DeepHealthResponse` | `ai-usage.json` | `GET /api/health/deep` |
| `listUsers` | `—` | `User[]` | `users.json` | `GET /api/admin/users` |
| `issuePasswordResetLink` | `userId` | `{ resetUrl, expiresAt, emailStatus }` | `password-resets.json` | `POST /api/admin/users/:userId/reset-link` |

---

## 6.7 Flows (Use Cases `UC-01` … `UC-16`)

### UC-01 Prepare and submit a version
```mermaid
flowchart TD
  A["SCR-05 Campaign Overview: Create asset"] --> B["SCR-07 Asset Page: Check no version in flight"]
  B -->|"Allowed"| C["SCR-08 Upload (Read Data Notice, Hash File)"]
  B -->|"Version in flight"| B1["New version hidden + in-flight notice"]
  C -->|"FILE_TYPE / TOO_LARGE / TOO_MANY_PAGES / HASH_MISMATCH"| C
  C -->|"Valid upload"| D["SCR-09 Draft Editor (Channel, Intent, Claims)"]
  D -->|"Discard draft"| E["SCR-07 Asset Page (v_n Discarded)"]
  D -->|"Missing intent / NO_PACK_FOR_CHANNEL"| D
  D -->|"Submit"| F["SCR-10 Version Page (Status: Scoring)"]
```

### UC-02 Scoring completes and results are explained
```mermaid
flowchart TD
  A["SCR-10 Version Page (Scoring)"] -->|"Refresh 2s, 4s, 8s, 15s"| B{"All runs settled?"}
  B -->|"Still scoring"| A
  B -->|"All succeeded or N/A"| C["SCR-10 Displays Final Score, Model Score, Gates G1-G7, Quotes, Regions"]
  C --> D["SCR-19 Notification sent to Preparer and Checkers"]
```

### UC-03 Scoring fails, then Retry
```mermaid
flowchart TD
  A["SCR-10 Version Page (Scoring)"] -->|"Timeout / 5xx / Watchdog 10m"| B["SCR-10 Status: scoring_failed"]
  B -->|"Safety block"| B1["Show 'AI could not assess' (No retry)"]
  B -->|"Transient failure & latest version"| C["Preparer or Admin presses Retry"]
  B -->|"Newer version exists"| C1["INVALID_TRANSITION refused"]
  C --> D["SCR-10 Round 2 runs failed checks only -> in_review"]
```

### UC-04 Checker overrides a check and approves
```mermaid
flowchart TD
  A["SCR-12 Review Queue"] --> B["SCR-13 Review Screen (Check 01 FAIL + Manual check)"]
  B -->|"Rule not_overridable"| B1["NOT_OVERRIDABLE error banner"]
  B -->|"Missing manual check or N/A"| B2["ApprovalReadinessBar blocks Approve"]
  B -->|"Override with reason & evidence"| C["Effective band updated; AI result kept"]
  C --> D["Tick manual checks & Confirm N/A"]
  D -->|"STALE_VERSION 409"| E["Reload SCR-13 latest state"]
  D -->|"Approve (APR-...)"| F["Version Approved -> Admin notified (SCR-19)"]
```

### UC-05 Rejection loop with comparison
```mermaid
flowchart TD
  A["SCR-13 Review Screen (v2 in_review)"] -->|"Reject with comment"| B["v2 becomes Rejected -> Maker notified (SCR-19)"]
  B --> C["SCR-07 Asset Page -> SCR-08 Upload v3 -> SCR-09 Submit"]
  C --> D["SCR-10 v3 Scoring -> in_review"]
  D --> E["SCR-11 Compare v3 vs v2 (Synced Zoom/Overlay + Diffs)"]
  E --> F["SCR-13 Checker approves v3"]
```

### UC-06 Escalation
```mermaid
flowchart TD
  A["SCR-13 Review Screen (v4 in_review)"] -->|"Escalate with comment"| B["v4 stays in_review (Flagged) -> Approve blocked"]
  B --> C["SCR-19 Admin notified -> SCR-14 Escalation List"]
  C --> D["Admin resolves escalation with comment"]
  D --> E["SCR-19 Checker notified -> SCR-13 Checker approves"]
```

### UC-07 Release with manifest, export and notification
```mermaid
flowchart TD
  A["SCR-15 Release List (All 7 gates Pass)"] -->|"Admin != preparer/approver clicks Release"| B["Confirmation Dialog -> POST release"]
  B --> C["Version Released & Locked -> SCR-16 Release Detail"]
  C --> D["Download File + Manifest JSON + HTML Summary"]
  C --> E["SCR-19 Owner & Preparer notified (email failure does not block)"]
```

### UC-08 Release blocked by a gate
```mermaid
flowchart TD
  A["SCR-15 Release List (v2 Approved, v3 Uploaded -> Superseded)"] --> B["Admin clicks Try release on v2"]
  B -->|"Gate 2 / 3 / 4 / 5 / 6 / 7 fails"| C["409 GATE_BLOCKED: Plain-word gate list shown"]
  C --> D["SCR-17 Version History records release_blocked event"]
```

### UC-09 Admin rejects an approved version
```mermaid
flowchart TD
  A["SCR-15 Release List (v7 Approved)"] -->|"Admin clicks Reject approved"| B{"Comment >= 10 chars & Admin != preparer?"}
  B -->|"No comment"| B1["VALIDATION_FAILED"]
  B -->|"Preparer is Admin"| B2["SEPARATION_OF_DUTIES"]
  B -->|"Valid"| C["v7 Rejected -> SCR-19 Maker notified -> SCR-08 Upload v8"]
```

### UC-10 Rule administration: guideline to published pack
```mermaid
flowchart TD
  A["SCR-20 Guidelines Upload (PDF <= 50 MB)"] -->|"Known template (NF-BG)"| B["Browser pdf.js + Template Parser"]
  A -->|"Unknown template"| B1["Background Model Extraction (Mismatches flagged)"]
  B --> C["SCR-21 Rule Review (PDF Page beside Draft Rule)"]
  B1 --> C
  C --> D["Org Admin edits/classifies & Approves Rules"]
  D --> E["SCR-22 Rule Packs: Assemble & Publish"]
  E --> F["SCR-06 Campaign Settings: Map Pack & Add Allowed Marks"]
```

### UC-11 Campaign and team setup
```mermaid
flowchart TD
  A["SCR-01 Sign In (Org Admin)"] --> B["SCR-04 Create Campaign"]
  B --> C["SCR-06 Settings -> Invite Member -> Copyable Link"]
  C -->|"Valid token"| D["SCR-02 Accept Invitation -> Set Password -> SCR-05"]
  C -->|"Expired token"| D1["Refused clearly"]
  A -->|"Forgotten password"| E["SCR-25 Org Admin Issues 24h Reset Link -> SCR-03"]
  C --> F["SCR-06 Lock Campaign (Stops uploads/submits/releases)"]
```

### UC-12 Self-approval and role bypass are refused
```mermaid
flowchart TD
  A["Dung prepares & submits AS-104 v1 (SCR-09)"] --> B["SCR-12 Review Queue excludes AS-104 v1"]
  B -->|"Direct URL to SCR-13"| C["SCR-13 Actions disabled ('You prepared this version')"]
  C -->|"API bypass attempt"| D["403 SEPARATION_OF_DUTIES -> Denied row logged (SCR-17/18)"]
  A -->|"Non-member opens URL"| E["SCR-26 404 Not Found"]
```

### UC-13 Read the history of a version
```mermaid
flowchart TD
  A["SCR-10 Version Page -> Link to History"] --> B["SCR-17 Version History (SGT Timestamps, IDs, Hashes)"]
  B -->|"Print audit summary"| B1["Browser Print View (@media print)"]
  B -->|"Admin / Org admin"| C["SCR-18 Campaign Activity (Filter outcome: denied)"]
  B -->|"Maker / Checker"| D["Denied & blocked rows hidden"]
```

### UC-14 Daily AI quota reached
```mermaid
flowchart TD
  A["SCR-09 Maker Submits Version"] -->|"Daily cap 150/150 reached"| B["SCR-10 Status: scoring_failed ('Daily AI quota reached')"]
  B --> C["SCR-24 AI Usage Status shows 150/150 & failure codes"]
  C --> D["Next day / Provider switch -> SCR-10 Maker clicks Retry -> in_review"]
```

### UC-15 Revoke a rule pack
```mermaid
flowchart TD
  A["SCR-22 Rule Packs: Org Admin revokes PRINT@1.0.0 with reason"] --> B["SCR-15 Approved v2 blocked on Gate 5"]
  B --> C["SCR-06 Admin maps PRINT@1.0.1"]
  C --> D["SCR-08 Maker uploads v3 -> SCR-10 Scored with @1.0.1 -> SCR-13 Approved -> SCR-15 Released"]
```

### UC-16 Review the override rate
```mermaid
flowchart TD
  A["SCR-23 Override-Rate Analytics (Admin / Org Admin)"] --> B["Filter by Campaign & Period -> Check 01 / p2 shows 30.0%"]
  B --> C["Inspect Top Overridden Rules (NF-LG-09)"]
  C --> D["Click Decision Link -> SCR-10 / SCR-17"]
```

---

## 6.8 Traceability

### 6.8.1 Screen → Use Cases → FRs

| Screen ID | Screen name | Use cases | Functional requirements |
|---|---|---|---|
| `SCR-01` | Sign In | UC-11 | FR-AUTH-01 |
| `SCR-02` | Accept Invitation | UC-11 | FR-AUTH-02, FR-AUTH-03 |
| `SCR-03` | Reset Password | UC-11 | FR-AUTH-04 |
| `SCR-04` | Home — My Campaigns & Work | UC-11, UC-13 | FR-CAMP-01, FR-CAMP-05, FR-REVIEW-01, FR-REL-01, FR-NOTIF-01 |
| `SCR-05` | Campaign Overview | UC-01, UC-11 | FR-CAMP-05, FR-CAMP-06 |
| `SCR-06` | Campaign Settings | UC-10, UC-11, UC-15 | FR-CAMP-02, FR-CAMP-03, FR-CAMP-04, FR-AUTH-02, FR-ROLE-01, FR-ROLE-02 |
| `SCR-07` | Asset Detail & Version List | UC-01, UC-05, UC-08 | FR-ASSET-01, FR-ASSET-08 |
| `SCR-08` | Upload New Version | UC-01, UC-08 | FR-ASSET-01 |
| `SCR-09` | Draft Editor | UC-01 | FR-ASSET-02, FR-ASSET-03, FR-ASSET-04, FR-ASSET-05 |
| `SCR-10` | Version Detail & Scoring Results | UC-02, UC-03, UC-14 | FR-ASSET-06, FR-SCORE-01 … 14 |
| `SCR-11` | Version Comparison | UC-05 | FR-ASSET-07 |
| `SCR-12` | Review Queue | UC-04, UC-12 | FR-REVIEW-01 |
| `SCR-13` | Review Screen | UC-04, UC-05, UC-06, UC-12 | FR-REVIEW-02 … 08, FR-REVIEW-10, FR-ROLE-04 |
| `SCR-14` | Escalation List | UC-06 | FR-REVIEW-06 |
| `SCR-15` | Release List | UC-07, UC-08, UC-09 | FR-REL-01, FR-REL-02, FR-REL-03, FR-REL-07 |
| `SCR-16` | Release Detail — Manifest & Export | UC-07 | FR-REL-04, FR-REL-05, FR-REL-06 |
| `SCR-17` | Version History | UC-13 | FR-HIST-01, FR-HIST-02 |
| `SCR-18` | Campaign Activity | UC-13 | FR-HIST-03 |
| `SCR-19` | Notifications | UC-05, UC-06, UC-07 | FR-NOTIF-01, FR-NOTIF-02 |
| `SCR-20` | Guidelines Library & Upload | UC-10 | FR-RULE-01, FR-RULE-02, FR-RULE-03 |
| `SCR-21` | Rule Review | UC-10 | FR-RULE-04 |
| `SCR-22` | Rule Packs | UC-10, UC-15 | FR-RULE-05, FR-RULE-06 |
| `SCR-23` | Override-Rate Analytics | UC-16 | FR-REVIEW-09 |
| `SCR-24` | AI Usage & System Health | UC-14 | FR-OPS-01, FR-OPS-03, FR-SCORE-11 |
| `SCR-25` | Users & Password-Reset Links | UC-11 | FR-AUTH-04 |
| `SCR-26` | Error States — 404 · 403 · Error | UC-12 | FR-ROLE-03, FR-OPS-02, FR-ASSET-06 |

### 6.8.2 Reverse Coverage Check (Use Case → Screens)

| UC | Title | Covered by screen(s) |
|---|---|---|
| `UC-01` | Prepare and submit a version | `SCR-05`, `SCR-07`, `SCR-08`, `SCR-09`, `SCR-10` |
| `UC-02` | Scoring completes and results are explained | `SCR-10`, `SCR-19` |
| `UC-03` | Scoring fails, then Retry | `SCR-10`, `SCR-19` |
| `UC-04` | Checker overrides a check and approves | `SCR-12`, `SCR-13`, `SCR-19` |
| `UC-05` | Rejection loop with comparison | `SCR-07`, `SCR-08`, `SCR-09`, `SCR-10`, `SCR-11`, `SCR-13`, `SCR-19` |
| `UC-06` | Escalation | `SCR-13`, `SCR-14`, `SCR-19` |
| `UC-07` | Release with manifest, export and notification | `SCR-15`, `SCR-16`, `SCR-19` |
| `UC-08` | Release blocked by a gate | `SCR-07`, `SCR-08`, `SCR-15`, `SCR-17` |
| `UC-09` | Admin rejects an approved version | `SCR-15`, `SCR-19` |
| `UC-10` | Rule administration: guideline to published pack | `SCR-06`, `SCR-20`, `SCR-21`, `SCR-22` |
| `UC-11` | Campaign and team setup | `SCR-01`, `SCR-02`, `SCR-03`, `SCR-04`, `SCR-05`, `SCR-06`, `SCR-25` |
| `UC-12` | Self-approval and role bypass are refused | `SCR-12`, `SCR-13`, `SCR-17`, `SCR-18`, `SCR-26` |
| `UC-13` | Read the history of a version | `SCR-04`, `SCR-10`, `SCR-17`, `SCR-18` |
| `UC-14` | Daily AI quota reached | `SCR-09`, `SCR-10`, `SCR-24` |
| `UC-15` | Revoke a rule pack | `SCR-06`, `SCR-08`, `SCR-10`, `SCR-13`, `SCR-15`, `SCR-22` |
| `UC-16` | Review the override rate | `SCR-10`, `SCR-17`, `SCR-23` |
