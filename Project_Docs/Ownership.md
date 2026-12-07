# Ownership — Brand Compliance AI

**Status:** v1.1 (Stage 5, 2026-12-07; slot holders filled, M6 moved to the M1 holder) · **Decisions:** slots M1–M6 (ADR-056), module assignment and generated hot files (ADR-057), gatekeeper (ADR-055, ADR-062)
Related: `Process.md` (how work flows), `SRS.md` §3.1 (FR mapping), `UX-UI.md` §6.4 (screens), `Data.md` (tables).

Each slot owns a **vertical slice**: its tables, contract files, API routes, domain rules, screens and E2E specs. A slot is filled by one person or one agent; the holder's name and GitHub handle are added when it is filled (ADR-056). The gatekeeper reads §3 to check that a pull request stays inside its slot's touch zone.

---

## 1. Slots

| Slot | Holder | GitHub | Main agent | Modules | FRs | Screens |
|---|---|---|---|---|---|---|
| **M1** | Member 4 | guest2150504-cmd | Codex | `assets` | FR-ASSET-01 … 08 (8) | SCR-07, SCR-08, SCR-09, SCR-11 |
| **M2** | Member 6 | hilnaim9-cmyk | Claude Code | `scoring`, `packages/llm`, `evals` | FR-SCORE-01 … 14 (14) | SCR-10 |
| **M3** | Member 5 | phuongtra2006 | Codex | `review` | FR-REVIEW-01 … 10 (10) | SCR-12, SCR-13, SCR-14, SCR-23 |
| **M4** | Member 7 | tamdm1105 | Claude Code | `release`, `history` | FR-REL-01 … 07, FR-HIST-01 … 03 (10) | SCR-15, SCR-16, SCR-17, SCR-18 |
| **M5** | Member 3 | ntdcecmat-max | Codex | `campaigns`, `roles`, `notifications` | FR-CAMP-01 … 06, FR-ROLE-01 … 04, FR-NOTIF-01 … 02 (12) | SCR-04, SCR-05, SCR-06, SCR-19 |
| **M6** | Member 4 | guest2150504-cmd | Codex | `auth`, `rules`, `admin` | FR-AUTH-01 … 04, FR-RULE-01 … 06, FR-OPS-03 (11) | SCR-01, SCR-02, SCR-03, SCR-20, SCR-21, SCR-22, SCR-24, SCR-25 |
| **Leader** | KEM | DK999vn | Claude Code | foundation (`ops`) | FR-OPS-01, FR-OPS-02 (2) | SCR-26, app shell and navigation |
| **Gatekeeper** | gatekeeper account | — | none: GitHub-hosted runner, conflicts go back to the holder (ADR-062) | merge queue (ADR-055, ADR-062) | — | — |

Totals: 67 FRs. M1 and M6 share one holder (the first M6 holder's machine failed); their touch zones do not overlap. The main agent column records which agent writes most of the slot's code; a pull request is always reviewed by an agent from another vendor (`Process.md` §5).

## 2. Use cases and E2E specs

| UC | E2E spec | Slot |
|---|---|---|
| UC-01 Prepare and submit a version | `e2e/uc01-prepare-submit.spec.ts` | M1 |
| UC-02 Scoring completes and results are explained | `e2e/uc02-scoring-results.spec.ts` | M2 |
| UC-03 Scoring fails, then Retry | `e2e/uc03-scoring-retry.spec.ts` | M2 |
| UC-04 Checker overrides a check and approves | `e2e/uc04-override-approve.spec.ts` | M3 |
| UC-05 Rejection loop with comparison | `e2e/uc05-rejection-loop.spec.ts` | M1 |
| UC-06 Escalation | `e2e/uc06-escalation.spec.ts` | M3 |
| UC-07 Release with manifest, export and notification | `e2e/uc07-release.spec.ts` | M4 |
| UC-08 Release blocked by a gate | `e2e/uc08-release-blocked.spec.ts` | M4 |
| UC-09 Admin rejects an approved version | `e2e/uc09-admin-reject.spec.ts` | M4 |
| UC-10 Rule administration: guideline to published pack | `e2e/uc10-rule-pack.spec.ts` | M6 |
| UC-11 Campaign and team setup | `e2e/uc11-campaign-team.spec.ts` | M5 |
| UC-12 Self-approval and role bypass are refused | `e2e/uc12-separation.spec.ts` | M5 |
| UC-13 Read the history of a version | `e2e/uc13-history.spec.ts` | M4 |
| UC-14 Daily AI quota reached | `e2e/uc14-quota.spec.ts` | M2 |
| UC-15 Revoke a rule pack | `e2e/uc15-revoke-pack.spec.ts` | M6 |
| UC-16 Review the override rate | `e2e/uc16-override-rate.spec.ts` | M3 |

An E2E spec crosses slots by nature; its owner writes it and asks the other owners for the pieces it needs.

## 3. Touch zones

A pull request may change only files in its slot's paths, the generated files in §4 (through their generator) and `pnpm-lock.yaml`. `<m>` stands for each module of the slot. **The gatekeeper parses this table; keep one row per slot and paths in backticks.**

| Slot | Paths |
|---|---|
| M1 | `apps/api/src/modules/assets/**`, `apps/web/src/modules/assets/**`, `packages/domain/src/assets/**`, `packages/contracts/src/schemas/assets.ts`, `packages/contracts/src/routes/assets.ts`, `packages/db/src/schema/assets.ts`, `fixtures/data/assets.json`, `fixtures/data/versions.json`, `fixtures/data/claims.json`, `e2e/uc01-*`, `e2e/uc05-*`, `e2e/a11y-assets*` |
| M2 | `apps/api/src/modules/scoring/**`, `apps/web/src/modules/scoring/**`, `packages/domain/src/scoring/**`, `packages/llm/**`, `evals/**`, `packages/contracts/src/schemas/scoring.ts`, `packages/contracts/src/routes/scoring.ts`, `packages/db/src/schema/scoring.ts`, `fixtures/data/runs.json`, `fixtures/data/results.json`, `fixtures/data/findings.json`, `fixtures/data/ai-usage.json`, `e2e/uc02-*`, `e2e/uc03-*`, `e2e/uc14-*`, `e2e/a11y-scoring*` |
| M3 | `apps/api/src/modules/review/**`, `apps/web/src/modules/review/**`, `packages/domain/src/review/**`, `packages/contracts/src/schemas/review.ts`, `packages/contracts/src/routes/review.ts`, `packages/db/src/schema/review.ts`, `fixtures/data/decisions.json`, `e2e/uc04-*`, `e2e/uc06-*`, `e2e/uc16-*`, `e2e/a11y-review*` |
| M4 | `apps/api/src/modules/release/**`, `apps/api/src/modules/history/**`, `apps/web/src/modules/release/**`, `apps/web/src/modules/history/**`, `packages/domain/src/release/**`, `packages/domain/src/history/**`, `packages/contracts/src/schemas/release.ts`, `packages/contracts/src/schemas/history.ts`, `packages/contracts/src/routes/release.ts`, `packages/contracts/src/routes/history.ts`, `packages/db/src/schema/release.ts`, `packages/db/src/schema/history.ts`, `fixtures/data/releases.json`, `fixtures/data/audit-events.json`, `e2e/uc07-*`, `e2e/uc08-*`, `e2e/uc09-*`, `e2e/uc13-*`, `e2e/a11y-release*`, `e2e/a11y-history*` |
| M5 | `apps/api/src/modules/campaigns/**`, `apps/api/src/modules/roles/**`, `apps/api/src/modules/notifications/**`, `apps/web/src/modules/campaigns/**`, `apps/web/src/modules/roles/**`, `apps/web/src/modules/notifications/**`, `packages/domain/src/campaigns/**`, `packages/domain/src/roles/**`, `packages/domain/src/notifications/**`, `packages/contracts/src/schemas/campaigns.ts`, `packages/contracts/src/schemas/notifications.ts`, `packages/contracts/src/routes/campaigns.ts`, `packages/contracts/src/routes/notifications.ts`, `packages/db/src/schema/campaigns.ts`, `packages/db/src/schema/notifications.ts`, `fixtures/data/campaigns.json`, `fixtures/data/memberships.json`, `fixtures/data/campaign-packs.json`, `fixtures/data/allowed-marks.json`, `fixtures/data/notifications.json`, `e2e/uc11-*`, `e2e/uc12-*`, `e2e/a11y-campaigns*`, `e2e/a11y-roles*`, `e2e/a11y-notifications*` |
| M6 | `apps/api/src/modules/auth/**`, `apps/api/src/modules/rules/**`, `apps/api/src/modules/admin/**`, `apps/web/src/modules/auth/**`, `apps/web/src/modules/rules/**`, `apps/web/src/modules/admin/**`, `packages/domain/src/auth/**`, `packages/domain/src/rules/**`, `packages/domain/src/admin/**`, `packages/contracts/src/schemas/auth.ts`, `packages/contracts/src/schemas/rules.ts`, `packages/contracts/src/schemas/admin.ts`, `packages/contracts/src/routes/auth.ts`, `packages/contracts/src/routes/rules.ts`, `packages/contracts/src/routes/admin.ts`, `packages/db/src/schema/auth.ts`, `packages/db/src/schema/invites.ts`, `packages/db/src/schema/rules.ts`, `fixtures/data/users.json`, `fixtures/data/invitations.json`, `fixtures/data/password-resets.json`, `fixtures/data/guidelines.json`, `fixtures/data/rules.json`, `fixtures/data/rule-packs.json`, `e2e/uc10-*`, `e2e/uc15-*`, `e2e/a11y-auth*`, `e2e/a11y-rules*`, `e2e/a11y-admin*` |
| Leader | Everything not listed above, including the app shells (`apps/api/src/*.ts`, `apps/web/src/*`), `packages/contracts/src/route.ts`, `packages/contracts/src/schemas/common.ts`, `packages/contracts/src/schemas/ops.ts`, `packages/contracts/src/routes/ops.ts`, `packages/db/src/index.ts`, `packages/db/src/schema/_shared.ts`, `packages/db/src/schema/ops.ts`, `fixtures/validate.ts`, `fixtures/data-access.ts`, `scripts/**`, `.github/**`, root configuration and `Project_Docs/` |

**Migrations** (`packages/db/migrations/**`) belong to whichever slot opens the migration-lane pull request (`Process.md` §7); only one is open at a time.

## 4. Generated files (anyone, only through the generator)

| File | Generator | Built from |
|---|---|---|
| `packages/contracts/src/index.ts` | `pnpm gen` | `packages/contracts/src/schemas/*.ts`, `routes/*.ts` |
| `packages/contracts/openapi.json` | `pnpm gen` | the route table |
| `packages/db/src/schema/index.ts` | `pnpm gen` | `packages/db/src/schema/*.ts` |
| `apps/api/src/modules.gen.ts` | `pnpm gen` | each `apps/api/src/modules/<m>/routes.ts` |
| `apps/web/src/screens.gen.ts` | `pnpm gen` | each `apps/web/src/modules/<m>/screens.tsx` (routes and menu entries) |
| `packages/db/migrations/meta/**` | `pnpm db:generate` | Drizzle Kit snapshots |
| `Project_Docs/AC.md` | `pnpm docs:ac` | module files and test titles |
| `pnpm-lock.yaml` | `pnpm install` | every `package.json` |

The gatekeeper runs `pnpm gen:check` and `pnpm docs:check` and returns a pull request whose generated files differ from what the generator produces.

## 5. Database rules by owner

Tables are in `packages/db/src/schema/<file>.ts`, one file per owner (§3). Triggers and grants are custom migrations (`Data.md` §4, §9).

| Rule (`Data.md` §4) | Owner | FR |
|---|---|---|
| Allowed transitions; Retry only on the latest version | M1 | FR-ASSET-04, FR-SCORE-10 |
| One version in flight per asset (partial unique index, already in the schema) | M1 | FR-ASSET-01 |
| Submission record and claims frozen after submit | M1 | FR-ASSET-02, FR-ASSET-03 |
| Separation of duties on `decision` and `release` | M5 | FR-ROLE-04 |
| Approve only without a standing FAIL, N/A confirmed, manual checks ticked, not escalated | M3 | FR-REVIEW-03 |
| Release gates expressible in SQL; locked after release | M4 | FR-REL-02, FR-REL-06 |
| Rule text frozen once approved; published packs immutable | M6 | FR-RULE-04, FR-RULE-05 |
| Append-only tables; `app_rw` and `migrator` roles | Leader | NFR in `SRS.md` §4 |

## 6. Shared pieces and who provides them first

Every slot calls these. Their owners deliver them in their first pull request after the freeze, so the others never wait long; until then, callers use the contract types and a stub.

| Piece | Where | Owner |
|---|---|---|
| App shell, session middleware, `apiError()` and the error shape, request id, feature flags | `apps/api/src/`, `packages/contracts/src/schemas/common.ts` | Leader (prototype step) |
| `recordEvent()`: history in the same transaction (FR-HIST-01) | `packages/domain/src/history/`, `apps/api/src/modules/history/` | M4 |
| Permission matrix and separation-of-duties checks (FR-ROLE-03, FR-ROLE-04) | `packages/domain/src/roles/` | M5 |
| `notify()` and the email sender (FR-NOTIF-01, FR-NOTIF-02); M6 sends invitation and reset emails through it | `packages/domain/src/notifications/`, `apps/api/src/modules/notifications/` | M5 |
| Signed file links (Cybersecurity T9) | `packages/domain/src/assets/` | M1 |
| Bands, overall result, effective band after overrides (FR-SCORE-07) | `packages/domain/src/scoring/` | M2 |
| `LlmProvider` and the Gemini adapter | `packages/llm/` | M2 |

## 7. Order of work

1. **Leader:** prototype on fixtures and CI/CD to production (process doc, execution steps 1–2), with every module behind its feature flag `<module>.enabled`, off by default.
2. **M4, M5:** `recordEvent()` and the permission matrix first.
3. **All slots in parallel**, one vertical slice at a time, following the slice order in `PRD.md`: upload and versioning (M1) → scoring (M2) → review (M3) → release (M4) and history (M4) → campaigns, roles, rule packs (M5, M6) → comparison, export, notifications, override rate.

Two tasks whose touch zones overlap run one after the other, never in parallel.
