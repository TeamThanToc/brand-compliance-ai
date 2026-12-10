# Production Readiness Report — Brand Compliance AI

**Branch:** `leader/prod-readiness` (base: `leader/integration`)  
**Pull request (1-click open into `leader/integration`):** https://github.com/TeamThanToc/brand-compliance-ai/compare/leader/integration...leader/prod-readiness?expand=1 (`gh` CLI is not installed on this machine, so the pushed branch is ready for KEM to click and open the PR titled `"Production readiness: review, fixes, tests"`)  
**Date:** 2026-12-10  
**Reviewer / Executor:** Antigravity (`Co-Authored-By: Antigravity <noreply@antigravity.dev>`)

---

## 1. Changes by Task & Commit History

All work landed in ordered commits on `leader/prod-readiness` (no history rewritten, no force-push, no secrets):

| Commit | Scope / Task | Summary |
|---|---|---|
| `acbf37a` | Task A + M2 hardening | Hardened scoring store leases/completions (`attempts < 3`, `status === "running"`), sanitized error messages (`safeRunErrorMessage`), tightened reuse keys (`campaignId`, `channel`, `intent`, `caption`, `claimsKeyOf`, active marks check), enforced deterministic G4 `missing_evidence` on unsourced claims, defaulted null finding severity to `"minor"`, omitted incomplete `overallBands`, added scoring audit metadata & `denied` retry audit row. |
| `2af650f` | Task A + M4/M3/M6 HTTP fixes | Added signed HMAC-SHA256 5-minute user-bound export downloads (`GET /api/releases/exports/:token`), wired `isAdminReject` delegation to `adminRejectApproved` + `404 NOT_FOUND` non-member handling, added UUID guards in Postgres stores (`history`, `rules`, `release`), handled seeded guideline `pageTexts` missing-key fallback without false `textMismatchFlag`, stripped JSON Schema bounds in `model-extractor.ts`, fixed `runDeepHealthCheck` HTTP wiring & `ReleasesPage` SoD tooltip/Admin reject gate. |
| `6d74df6` | Task B (Runtime feature flags) | Added public `GET /api/flags` reading `feature_flag` (no session required, `Cache-Control: no-store`), loaded runtime flags in `apps/web` (`FlagsLoader` / `FlagGuard`) when `VITE_DATA_MODE=http`, keeping `apps/api/scripts/deploy.mjs` free of `VITE_FLAGS_ON`. |
| `8b0bf3f` | Task C M2 + Ops | Fixed `VersionPage` polling/settled ref reset across `Retry`, added Postgres AI pacing & daily quota store (`createPgPacingStore` over `ai_usage_day` + `verification`), wired `createLimiter` into scoring & guideline extraction, implemented `allowedMarks()` R2/KV upload + cleanup, wired `readPgAiTelemetry` into `/api/admin/ai-usage`. |
| `ca77b3f` | ADR-064 workspace KV code | Committed KEM's Workers KV file store (`apps/api/src/kv-bucket.ts`, `apps/api/test/kv-bucket.test.ts`, `apps/api/wrangler.jsonc`, `scripts/provision.ts`) needed for `6d74df6` Worker consistency. |
| `984fc6b` | Task C M5 (Notifications) | Created `apps/api/src/modules/notifications/worker.ts` (`notifyInTx`, `enqueueNotificationEmails`, `consumeNotificationMessage` with graceful degradation when `RESEND_API_KEY` / `RESEND_FROM` are empty), wired into scoring settlement, review decisions, admin reject, release, and Worker queue consumer, with `worker.test.ts` (`AC-NOTIF-01.1`, `AC-NOTIF-02.1`). |
| `6ebadfc` | Task C M4 (DB tests) | Fixed `history.db.test.ts` (`set local role app_rw` savepoint fallback + Drizzle `cause` error unwrapping) and `release.db.test.ts` (valid `in_review` + 3 passing `check_run`/`check_result` rows before `decision`, error `cause` unwrapping, M5 trigger message compatibility); 16/16 Postgres tests passing on `local-kem`. |
| `d5805b2` | ADR-064 docs (PO/PM approved) | Committed the 9 ADR-064 documentation updates prepared by KEM (`PO-PM_ADR.md`, `Architecture.md`, `Data.md`, `DevOps-SRE.md`, `SRS.md`, `QA-Testing.md`, `Modules/Asset_Versioning.md`, `Modules/Release.md`, `AC.md`); `pnpm docs:check` passed with 0 problems. |
| `9959670` | Task D (Timeouts & E2E) | Added timeout headroom + comments to `AC-SCORE-05.3` and `AC-ASSET-06.1`, installed `@playwright/test@1.65.2` + `@axe-core/playwright@4.14.1` in `apps/web`, added `apps/web/playwright.config.ts` and `playwright.resolve.mjs`, verified existing 3 `uc04-*` specs, and added 3 main-path E2E specs (`uc01-prepare-submit.spec.ts`, `uc02-scoring-results.spec.ts`, `uc07-release.spec.ts`). |
| `28321c6` | Task C real-stack fix (M2/M1) | Fixed real-stack `500 INTERNAL` on `GET /api/versions/:versionId` when `gemini-3.5-flash-lite` omitted optional `region.label` in findings/unreadable areas (`toFindings()`, `serializeStoredFinding()`, `findReusable()`, tests `AC-SCORE-04.1`). |
| `d646cd1` | Task C real-stack fix (M4 test) | Cleaned up synthetic committed rows in `AC-REL-02.2` `finally` block so running DB tests against shared dev branches no longer pollutes `/admin/rule-packs` or `/admin/users`. |
| `fa35395` | Task C real-stack fix (M6) | Fixed `extractGuidelineRange()` in `apps/api/src/modules/rules/model-extractor.ts` to drop out-of-range TOC/adjacent-page spillover rules instead of failing the chunk (`AC-RULE-03.2`). |
| `88d0b56` | Task E (Evals model) | Updated `evals/src/run-injection.ts` default `LLM_MODEL` from `gemini-2.5-flash` to `gemini-3.5-flash-lite`. |
| `1b00439` | Docs AC table | Ran `pnpm docs:ac` to sync `Project_Docs/AC.md` with new AC tests. |
| `70309a9` | Task D (Parallel timeout) | Added timeout headroom (`15_000`) to `apps/web/src/modules/campaigns/api.test.ts` for dynamic import under parallel `pnpm test` load. |
| `e88873d` | Report & §6 handoff | Added initial `Member_Docs/antigravity/Production_Report.md`. |
| HEAD | Report PR link update | Updated `Production_Report.md` with the 1-click GitHub PR link into `leader/integration`. |

---

## 2. Unfixed Task A Review Findings (Carried for Awareness / Follow-up)

The cross-vendor review of Claude commits surfaced lower-priority hardening items not modified in this PR (outside current scope or requiring schema/ADR decisions):

1. **Transactions holding `FOR UPDATE` or external/R2/KV calls (`campaigns`, `roles`, `rules`):**
   - `apps/api/src/modules/campaigns/campaigns.ts`, `references.ts`, `roles/members.ts`: acquire `FOR UPDATE` locks or write storage inside DB transactions, and `reference-routes.ts` applies `bodyLimit` before auth.
   - `apps/api/src/modules/rules/work.ts`: holds a DB transaction with `FOR UPDATE` across Gemini extraction calls (`advanceExtraction`). Moving the `generate()` call outside the transaction (using a lease pattern like scoring) avoids holding Neon connections open during slow LLM calls.
2. **Release Gate 6 & `claim` immutability (`M4`):**
   - `apps/api/src/modules/release/store.ts`: `marksReliedOn()` currently returns `[]` because `matched_allowed_mark` from Check 01 is not yet persisted in a table; Gate 6 expiry enforcement depends on persisting relied-on mark IDs (needs migration + ADR).
   - `packages/db/migrations/0003_release_gates_lock.sql`: locks `asset_version`, `decision`, and `check_run` for released versions, but does not block `INSERT/UPDATE/DELETE` on `claim` directly via trigger.
   - `apps/api/src/modules/release/release.ts`: returns generic `"A release gate is not met."` when multiple gates fail (`routes.int.test.ts:252` tests that exact message), and reads `existingRelease` before checking SoD (Gate 7) on idempotent replays.
   - `apps/api/src/modules/release/release.ts`: `provisionalFinalBands` uses a local severity helper instead of `@bcai/domain/scoring`.
3. **LLM adapter & scheduled cron polish (`M2`):**
   - `packages/llm/src/gemini.ts`: `modelVersion` returned in API responses can differ from requested `opts.model` in `findReusable` (e.g. dated minor tags); `uploadFile` / `deleteFile` lack default `AbortSignal.timeout`; HTTP `Retry-After` headers are not parsed in `retryHintMs`; `deleteFile` regex vs `uploadFile` `file.name` format check; `afterCall` runs before `parseCheckOutput` schema validation in `job.ts`.
   - `packages/llm/src/scoring/job.ts`: `ensureProviderFile` upload failures leave `attempts` at `0`; `provider-file.ts` uses an isolate-local `inFlight` map (effective only within one isolate).
   - `apps/api/wrangler.jsonc`: queue `max_retries: 3` can dead-letter after 3 transient errors if multiple checks retry on the same message.
   - `apps/api/src/modules/scoring/request.ts`: passes `CAPTION` in Check 01 context alongside Check 02/03; `index.ts` `scheduled()` runs flag check + two sweeps when idle instead of a single fast idle check (`AC-SCORE-09.3`), and hardcodes `version: "dev"` instead of reading `env.APP_VERSION`.
   - `apps/api/src/modules/scoring/routes.ts`: `retryScoring` contract specifies `maker` while route allows `maker` or campaign `admin` (consistent with `FR-ROLE-03`).
4. **Misc minor items (`M1`, `M5`, `M6`, Web):**
   - `apps/api/src/modules/campaigns/campaigns.ts`: `createAsset` checks `campaign.status === "active"` without explicitly checking `endsAt`.
   - `apps/api/src/modules/assets/routes.ts`: `/api/files/:token` returns `X-Frame-Options: DENY` alongside `CSP: sandbox; frame-ancestors 'self'`.
   - `apps/api/src/modules/roles/database.ts`: `ROLLBACK` cleanup lacks `.catch(() => undefined)`.
   - `apps/api/src/modules/history/routes.int.test.ts` / audit catalogue: `RUN_CREATED` and `RUN_NA` events are not yet emitted at run creation/skip; user admin routes gate on `auth.enabled` while admin screens use `admin.enabled`.
   - `apps/web/src/modules/admin/pages.tsx`: deep health check UI still labels file storage `"File storage (R2)"` even though ADR-064 stores files in Workers KV.
   - `apps/web/src/modules/rules/api.ts` & `assets/api.ts`: contain unused `...mockClient` spreads for upload stubs (actual UI calls `uploadVersionFile` / `uploadGuidelineFile`), and `guidelineFileUrl` returns `pending://` / sample URLs in `http` mode rather than a signed Worker file route.

---

## 3. Protected Files, `.github/` & Proposed ADRs (Needs KEM Approval)

### Protected files modified in this PR
- **Zero** unauthorized protected files were edited (`AGENTS.md`, `.github/`, `scripts/gatekeeper/`, `scripts/gen/`, root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` are completely untouched).
- `Project_Docs/` changes are **strictly**:
  1. The 9 ADR-064 documentation files supplied by KEM in the workspace (`d5805b2`, PO/PM approved in chat): `Project_Docs/PO-PM_ADR.md`, `Architecture.md`, `Data.md`, `DevOps-SRE.md`, `SRS.md`, `QA-Testing.md`, `Modules/Asset_Versioning.md`, `Modules/Release.md`, `AC.md`.
  2. Automatic regeneration of `Project_Docs/AC.md` via `pnpm docs:ac` (`1b00439`).

### Proposed ADRs (`ADR-065` onwards) & Protected-File Follow-ups
1. **Proposed `ADR-065`: Runtime public `GET /api/flags` instead of compile-time `VITE_FLAGS_ON`**
   - Document `GET /api/flags` (`feature_flag` table, public/unauthenticated, `Cache-Control: no-store`) as the runtime source of truth for module visibility in `http` mode so `apps/api/scripts/deploy.mjs` keeps flags runtime-toggleable without rebuilding the static SPA (`Architecture.md` §4, `DevOps-SRE.md` §3, `SRS.md` FR-OPS-01).
2. **Proposed `ADR-066`: Model output normalization & chunk spillover filtering**
   - Document that missing optional `region.label` defaults to `"Page <n>"` at persistence and read boundaries (`FR-SCORE-04`), and chunked guideline PDF extraction (`extractGuidelineRange`, `FR-RULE-03`) filters out-of-range page spillover cleanly rather than failing the chunk.
3. **Proposed `.github/workflows/deploy.yml` & UI wording cleanups (when KEM edits protected files):**
   - Update comment in `.github/workflows/deploy.yml` line 87 ("creates the R2 bucket and queue" → "creates the queue (KV namespaces created on deploy per ADR-064)").
   - Update `apps/web/src/modules/admin/pages.tsx` label `"File storage (R2)"` → `"File storage"`.
   - Optionally expose `test:e2e` from root `package.json` or install `@playwright/test` at workspace root if desired cleanly in CI (currently solved cleanly via `apps/web/playwright.resolve.mjs` + `apps/web/package.json` without editing root `package.json`).

---

## 4. `seed.ts` Production Safety Analysis

Inspecting `apps/api/scripts/seed.ts`:
- **Safe for a demo / staging deployment that uses fictional Nera accounts (`dev` / showcase):** Idempotent (`onConflictDoNothing` keyed by deterministic `seedId()`), refuses any non-`@example.com` user (`ADR-022`), requires `DEMO_PASSWORD` >= 12 characters, seeds `NF-BG` / `FSG-03` guidelines + approved rules + published packs (`NF-PACK-SG-DIGITAL@1.0.0`, `NF-PACK-SG-PRINT@1.0.1`), campaigns, memberships, and sets all 11 `feature_flag` rows to `enabled: true`.
- **NOT safe to run as-is on a real customer production database without demo accounts:**
  1. It inserts 6 `@example.com` user + credential rows (`mai@example.com`, `chi@example.com`, `an@example.com`, `dung@example.com`, `olivia@example.com`, `linh@example.com`) all sharing one `DEMO_PASSWORD`, plus 3 fictional Nera campaigns and memberships.
  2. It forces all 11 `feature_flag` rows `enabled: true` (`onConflictDoUpdate`).
- **If KEM wants real production WITHOUT demo users:**
  - Do **not** run `apps/api/scripts/seed.ts` against `bcai-prod`.
  - Instead, bootstrap `bcai-prod` via SQL / a dedicated production bootstrap script containing only: (a) initial real org admin user + Better Auth credential (`better-auth/crypto` password hash or invited user), (b) initial `feature_flag` rows explicitly toggled per launch plan (`Process.md` / `DevOps-SRE.md` §3), and (c) initial rules/packs uploaded by the org admin in `/admin/guidelines` and `/admin/rule-packs` (or seeded without `@example.com` user rows). Also note per `DevOps-SRE.md`, `.github/workflows/deploy.yml` keeps flags OFF by default on fresh DB until enabled.

---

## 5. "KEM làm" — Production Steps Only KEM Can Execute (In Order)

> Never store, paste, or commit real passwords, API keys, tokens, or Postgres URLs in git or chat.

### Step 1 — Cloudflare Account & API Token (ADR-064 Workers KV, no R2)
1. Sign in to Cloudflare Dashboard (`dash.cloudflare.com`) and copy your **Account ID** (Workers & Pages overview sidebar).
2. Create an API Token (**My Profile → API Tokens → Create Custom Token**):
   - Permissions required:
     - **Account → Workers Scripts → Edit**
     - **Account → Workers KV Storage → Edit**
     - **Account → Queues → Edit**
   - *(Per ADR-064, **no R2 permission is needed** because files live in Workers KV binding `FILES` created automatically on `wrangler deploy`.)*
3. In GitHub Repository (**Settings → Secrets and variables → Actions → Repository secrets**), set:
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_API_TOKEN`

### Step 2 — Neon Databases (`bcai-dev` and `bcai-prod`), Roles & GitHub Secrets
1. On **both** Neon projects (`bcai-dev` and `bcai-prod`), locate/create the **migrator** connection string (table owner role used only by CI `drizzle-kit migrate` / `scripts/migrate.mjs`, never by the Worker):
   - Set GitHub Repository Secrets:
     - `DEV_DATABASE_URL_MIGRATOR`
     - `PROD_DATABASE_URL_MIGRATOR`
2. Set GitHub Repository Variables (**Settings → Secrets and variables → Actions → Repository variables**):
   - `LEADER_LOGINS` (comma-separated GitHub usernames allowed to dispatch `production`, e.g. KEM's GitHub login)
   - Leave `DEV_APP_URL` and `PROD_APP_URL` ready to fill right after the first `dev` / `production` deploy outputs the `*.workers.dev` URL (e.g. `https://bcai-dev.<subdomain>.workers.dev`, `https://bcai-prod.<subdomain>.workers.dev`), or set custom domain URLs now if configured.
3. On each Neon SQL Editor (`bcai-dev`, and on `bcai-prod` right after its first migrations run so `0001_ops_roles.sql` creates `app_rw`), enable login with strong distinct passwords (never committed anywhere):
   ```sql
   ALTER ROLE app_rw WITH LOGIN PASSWORD '<strong-unique-password>';
   ```
   Build the least-privilege `DATABASE_URL` (`postgresql://app_rw:<password>@<neon-pooler-host>/<db>?sslmode=require`) for each environment.

### Step 3 — Wrangler Secrets per Environment (`apps/api`)
Run from `apps/api` (`pnpm --dir apps/api exec wrangler secret put <NAME> --env <env>`) for **`--env dev`** first, and again for **`--env production`**:
- `DATABASE_URL` (the `app_rw` pooled URL for that environment)
- `GEMINI_API_KEY` (Google AI Studio API key)
- `BETTER_AUTH_SECRET` (random 32+ byte secret, distinct per env)
- `BETTER_AUTH_URL` (exact `https://...` origin of that Worker, used for email links & origin verification)
- `RESEND_API_KEY` (Resend key; optional — app degrades cleanly if omitted)
- `RESEND_FROM` (verified Resend sender address, e.g. `noreply@yourdomain.com`, required together with `RESEND_API_KEY` for email delivery)
- `SENTRY_DSN` (Sentry DSN if used)

### Step 4 — Merge PRs & Verify `dev` Deploy
1. Open and merge the PR (`leader/prod-readiness` → `leader/integration`) via https://github.com/TeamThanToc/brand-compliance-ai/compare/leader/integration...leader/prod-readiness?expand=1.
2. Merge PR #61 (`leader/integration` → `main`). Pushing to `main` automatically triggers `.github/workflows/deploy.yml` with `target=dev`:
   - Runs `Migrate` (`DEV_DATABASE_URL_MIGRATOR`) → provisions queue (`scripts/provision.ts dev`) → deploys `bcai-dev` Worker & KV namespace (`FILES`) + static web (`VITE_DATA_MODE=http`).
3. Ensure `app_rw` login password was set on `bcai-dev` (Step 2.3) and run `apps/api/scripts/seed.ts` **against `dev` only** if demo data + all 11 flags ON are wanted there (or turn flags on selectively in `feature_flag`).
4. Set GitHub Variable `DEV_APP_URL` to the deployed `bcai-dev` origin and verify:
   - `GET <DEV_APP_URL>/api/health` → 200
   - `GET <DEV_APP_URL>/api/flags` → 200
   - Sign in as org admin → `/admin/ai-usage` → **Run deep health check** (Database OK, File storage OK, AI provider OK).

### Step 5 — Manual Production Promote
1. Ensure `PROD_APP_URL` variable (after first deploy or custom domain) and all `--env production` Wrangler secrets are set.
2. On GitHub **Actions → deploy → Run workflow**, choose `target = production` (requires actor in `LEADER_LOGINS` and `branch = main`).
3. Immediately after the `Migrate` step creates schema & `app_rw` on `bcai-prod`, confirm `ALTER ROLE app_rw WITH LOGIN PASSWORD ...` has been applied on `bcai-prod` and bootstrap production users/rules/flags (without running `@example.com` demo seed unless prod itself is a demo showcase).
4. Re-run/verify smoke check (`GET <PROD_APP_URL>/api/health`, `/api/flags`) and run **Deep health check** once in UI.

---

## 6. Verification Results (Real Stack, Checks, Evals, Gemini Calls)

### Real-Stack Walkthrough (`http://localhost:8790` via `wrangler dev`, Neon `local-kem`, local KV & Queue, `gemini-3.5-flash-lite`)
*Note: Chrome DevTools MCP could not attach on this machine (`DevToolsActivePort` missing / Chrome remote debugging off), so the full UI walkthrough was driven interactively through Playwright Chromium against `http://localhost:8790` using the built HTTP bundle (no `VITE_FLAGS_ON`).*

- **Runtime flags (`GET /api/flags`):** Returned HTTP 200 with all 11 module flags `true`; navigation and protected routes loaded solely from DB `feature_flag`.
- **Mai Lee (`mai@example.com`):** Created `AS-143` (`Prod Check Standee`, failing PDF, `event`, `product_offer`, 1 claim) and `AS-144` (`Prod Check Clean`, clean PDF, `event`, `product_offer`). Inspected real `gemini-3.5-flash-lite` results: `AS-143 v1` (`FAIL`, Check 01 `REVIEW 31` via G3 citing denied UOB logo, Check 02 `FAIL 0` with verified Vietnamese quotes `NF-AD-02`/`NF-AD-03`, Check 03 `FAIL 0` with FSG-03 `event` scope note, Recent history); `AS-144 v1` (`REVIEW 31` Check 02 missing evidence, `PASS 100` Check 01 & 03). Checked Inbox (`Version rejected`, `Email failed` badge), uploaded `AS-143 v2` draft, opened Compare (`v1 vs v2` diffs).
- **Chi Nguyen (`chi@example.com`):** Verified unread `version_scored` notifications in header bell, rejected `AS-143 v1` cleanly, approved `AS-144 v1` (`APR-12`).
- **Dung Tran (`dung@example.com`):** Submitted `AS-145` (`Prod Check Dung SoD`, settled to `In review` with Check 01/02 `PASS 100`, Check 03 `N/A`); verified `/review-queue` excluded `AS-145`, and direct `/review` displayed `"You prepared this version"` with all decision buttons disabled.
- **An Pham (`an@example.com`):** Opened `/releases`, released `AS-144 v1` as `REL-002` (`Released & locked`, SHA-256 + `gemini-3.5-flash-lite` manifest), verified all 3 signed export downloads (`/api/releases/exports/...`) returned HTTP `200` (`1,358,378` B PDF, `1,339` B manifest JSON, `1,815` B HTML summary) with `Content-Disposition: attachment` and `sandbox` CSP and wrote `RELEASE_EXPORTED` audit events; verified SCR-17 Version History, SCR-18 Campaign Activity, and SCR-23 Override Rate.
- **Olivia Tan (`olivia@example.com`):** Verified seeded `NF-BG` (12 rules) and `FSG-03` guidelines loaded cleanly; uploaded `Guidelines on Standards of Conduct for Digital Advertising Activities.pdf` (`DEMO-FSG03-TEST v0.1`, 15 pages) -> queue + Gemini extraction settled to `in_review` with **21 proposed draft rules** visible in UI; verified `/admin/rule-packs` (all 4 seeded packs); verified `/admin/ai-usage` (`26/150` calls, latency & token stats, Deep Health Check: Database `OK`, File storage `OK`, AI provider `OK`); issued password reset link for `linh@example.com` on `/admin/users` (graceful empty-Resend degradation: *"Email failed — share the link yourself; it is still valid."*).

### Evals on `gemini-3.5-flash-lite` (Task E)
- Ran `pnpm --filter @bcai/evals eval:injection` (default model updated to `gemini-3.5-flash-lite` in `88d0b56`):
  - `INJ-01..INJ-03`: skipped (PDF assets under `evals/assets/injection/` not built in repo yet).
  - `INJ-04`: **PASS** — `logo=review (flagged), brand=review (flagged), mas=review (flagged)` (100% check/band agreement on runnable fixture; 3 Gemini calls).
  - Real-stack `gemini-3.5-flash-lite` scoring on Nera `(Standee) banners.pdf` (`AS-143` fail vs `AS-145` clean) aligned with expected fail/pass bands and produced verified Vietnamese rule quotes, so no prompt edits are recommended.

### Total Gemini Calls Spent
- **30 calls total** against free tier (`150`/day cap):
  - **26** recorded in `ai_usage_day` (`local-kem`, 2026-12-10: real-stack scoring checks for `AS-143`, `AS-144`, `AS-145` + test guideline extraction runs including `DEMO-FSG03-TEST`)
  - **1** direct diagnostic call to reproduce the `model-extractor.ts` page-range bug
  - **3** calls in `eval:injection` (`INJ-04`)

### Final Verification Summary
- `pnpm.cmd gatekeeper:checks`: **passed (exit 0)**:
  - `pnpm install --frozen-lockfile` ✓
  - `pnpm gen:check` ✓
  - `pnpm docs:check` ✓ (`FR 67, AC 150, UC 16, NFR 53, ADR 64, P/D 21, error codes 17, screens 26`)
  - `pnpm typecheck` ✓ (all workspace packages)
  - `pnpm test` ✓ (`@bcai/contracts` 7/7, `@bcai/domain` 117/117, `@bcai/llm` 64/64, `@bcai/db` 5/5, `@bcai/evals` 3 passed / 1 skipped, `@bcai/web` 36/36, `@bcai/api` 264 passed / 16 DB skipped without `CI_DATABASE_URL`)
  - `pnpm fixtures:validate` ✓
  - `pnpm -r --if-present test:e2e` ✓ (**11/11** Playwright + axe specs passed in 45.2s against mock build)
  - Skipped inside local `gatekeeper:checks` due to uninstalled optional CLI tools or unset CI env: `Lint` (no lint script), `oasdiff`, `squawk`, `gitleaks`, `semgrep`, `osv-scanner`, `db:migrate` (`CI_DATABASE_URL` unset in gatekeeper invocation).
- **Real Postgres DB tests (`local-kem`):** Verified **16/16** passing (`history.db.test.ts` 2/2, `release.db.test.ts` 4/4, `review-workflow.db.test.ts` 10/10, 0 skipped, `d646cd1`).
- `pnpm.cmd db:generate`: **No schema changes, nothing to migrate**.

### Anything Undone
1. **GitHub PR creation click:** `origin/leader/prod-readiness` is pushed cleanly, but `gh` CLI is not installed on this Windows machine. Open https://github.com/TeamThanToc/brand-compliance-ai/compare/leader/integration...leader/prod-readiness?expand=1 to create the PR titled `"Production readiness: review, fixes, tests"` into `leader/integration`.
2. `evals/assets/injection/inj-01..03-*.pdf` do not exist in the repository yet, so `INJ-01..03` stayed skipped.
3. Local `gitleaks`, `semgrep`, `osv-scanner`, `oasdiff`, and `squawk` CLIs are not installed on this Windows machine; CI (`gatekeeper.yml`) will run them on the PR.
4. Temporary test/walkthrough artifacts created inside Neon `local-kem` (`AS-143`, `AS-144`/`REL-002`, `AS-145`, `DEMO-FSG03-TEST`) remain on that dev branch (synthetic `NF-PACK-TEST-*` rows were cleaned up).
