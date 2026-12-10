# DevOps and SRE — Brand Compliance AI

**Status:** v0.4 (Stage 5, 2026-12-07) · **Decisions:** Wrangler config + GitHub Actions (ADR-020), Sentry Developer + Cloudflare logs (ADR-021), background timing that lets the database sleep (ADR-035)
Related: `Architecture.md`, `QA-Testing.md`, `Cybersecurity.md`. Process details (gatekeeper, ownership) are fixed at Stage 5 in `Process.md`.

**What changed in v0.2:** the health check no longer touches the database and the sweep runs hourly, because any query wakes Neon for at least 5 minutes and a 5-minute timer would use about 180 CU-hours a month against 100 included; CI reuses one Neon branch; watchdog replaces the 5-minute sweeper in the runbook; sign-in spike S8.

**What changed in v0.3:** the gatekeeper is a GitHub Actions workflow on a self-hosted runner (ADR-055); runbook for a gatekeeper machine that is off.

**What changed in v0.4:** the gatekeeper runs on GitHub-hosted runners (ADR-062), because no member's machine met the self-hosted requirements; runbook for when the included minutes run out.

---

## 1. Environments

| Env | Where | Database | Purpose |
|---|---|---|---|
| **local** | `wrangler dev` on a member's machine, local KV and queue simulation | Neon **dev project**, one branch per task | Development, unit and integration tests |
| **dev** | A dev Worker on `workers.dev` | Neon dev project, branch `dev` | Shared integration, preview for the leader |
| **prod** | Production Worker | Neon **prod project** | Demo and final delivery |

Separate Neon projects keep the free-tier budgets apart (10 branches and 100 CU-hours per project per month). Secrets differ per environment. Files use a separate Workers KV namespace per environment (ADR-064), created by `wrangler deploy`.

## 2. Infrastructure as code

- `wrangler.jsonc` declares the Worker, static assets, the KV binding for files (ADR-064), Queue (producer and consumer), one hourly cron trigger (the backstop sweep) and per-environment variables. It is reviewed like code.
- A short script `scripts/provision.ts` creates what Wrangler cannot declare (for example the bucket and queue on first setup) and is idempotent.
- Neon projects, branches and roles are created by a documented script using the Neon CLI or API.
- **Honest limit:** this is declarative config plus scripts, not full Terraform-style infrastructure as code. It satisfies the brief's intent for a demo; moving to OpenTofu is possible later (ADR-020).

## 3. Delivery pipeline

```
member PR ──► gatekeeper (GitHub-hosted):      rebase → lint → typecheck → unit → property
                         → worker integration → DB tests → contract (oasdiff)
                         → migration lint (Squawk) → E2E (main flows)
                         → Gitleaks · Semgrep · OSV-Scanner
               green ──► merge to main ──► GitHub Actions: deploy to dev
                         ──► smoke test ──► manual promote ──► deploy to prod (flags off by default)
```

- **Heavy checks run on GitHub-hosted runners** (ADR-055, ADR-062): `ubuntu-latest`, 2 CPU and 8 GB RAM for a private repository; each run installs Node, pnpm and the pinned check tools. The included Actions budget (12 USD a month, about 2,000 Linux minutes on private repos) pays for the gatekeeper and the deploys; at about 15–20 minutes per pull request it holds about 100–130 pull requests a month. The spending limit stays at 0 USD. One queue loop handles `ready` PRs oldest first; a concurrency group keeps one loop at a time.
- **CI database:** one reusable `ci` branch in the Neon dev project, reset from its parent before each run, so CI never adds to the 10-branch limit.
- **Deploy** with `wrangler deploy` from Actions using a scoped Cloudflare API token stored as a GitHub secret.
- **Promote to prod** is a manual step by the leader or gatekeeper after the dev smoke test passes.
- **Migrations** run before the new Worker is deployed, with the `migrator` role from CI only; changes are **expand first, contract later**.
- **Rollback:** redeploy the previous Worker version (Wrangler keeps versions); migrations are backward compatible for one release so rollback does not need a database restore.
- **Feature flags** (OpenFeature with a flags table in Neon) keep unfinished modules off in prod during parallel work.

## 4. Configuration and secrets

| Item | Where |
|---|---|
| LLM key, auth secret, DB URLs, email key, Sentry DSN | Wrangler secrets per environment; GitHub secrets for CI |
| Non-secret config (`LLM_PROVIDER`, `LLM_MODEL`, daily call cap, concurrency, timeouts, file limits) | `wrangler.jsonc` vars |
| Local development | `.dev.vars` (git-ignored); template `.dev.vars.example` |

Never print or log secrets; Gitleaks runs in pre-commit and CI.

## 5. Observability

| Signal | Tool | Notes |
|---|---|---|
| Errors and exceptions | **Sentry Developer** (1 user, about 5,000 errors per month) | Alerts go to a shared team email; Sentry MCP lets an agent read errors |
| Request and consumer logs | Cloudflare Workers logs | Retention is short; do not rely on it for audit (the audit table is the record) |
| Business events | `audit_event`, `check_run`, `ai_usage_day` | Queryable: failures, retries, denied attempts, time to score |
| Uptime | A free ping service on `/api/health` | **Liveness only:** app version and time; it never queries the database. `/api/health/deep` (org admins only, used by hand) also checks the database, R2 and the provider |
| AI usage | Counters in the DB (calls, tokens if returned, failures) | Feeds the daily cap and the status page |
| Agent token use | `ccusage` for Claude Code | Weekly check |

Every log line carries `requestId`; consumer logs also carry `versionId` and `runId`.

**Weekly indicators:** PRs returned by the gatekeeper, returns per PR, AC rows green, scoring failure rate, override rate, p95 time to first score.

## 6. Service levels for the demo

This is a demo, not a production service. Targets are for rehearsal and for the evaluation:

| Indicator | Target |
|---|---|
| API p95 latency, excluding scoring | ≤ 500 ms after the database is warm |
| First score ready | ≤ 60 s for a typical asset (PRD §3.3) |
| Versions stuck in `scoring` beyond 10 min | 0 |
| Release and decision writes lost | 0 (transactional) |
| Demo script success on production, two runs in a row | Yes |

No error-budget policy is needed; breaching a target triggers a fix before the next demo rehearsal.

## 7. Operating the free tiers

| Limit | Practice |
|---|---|
| Neon: autosuspend after 5 min, 100 CU-hours per project per month | **Nothing touches the database on a short timer:** no keep-warm, health check without database, sweep at most hourly (about 15 CU-hours a month at the minimum size). Warm the database by hand with `/api/health/deep` 5 minutes before a demo. Check the usage page weekly |
| Neon: 10 branches per project | In the dev project: `main`, `dev`, `ci` and at most 7 task branches. Delete a task's branch when its PR merges; a script lists branches older than 7 days |
| Workers Free: 100,000 requests/day, 10 ms CPU | Spike S1/S2 confirm headroom; avoid polling from the UI (use backing-off refresh) |
| Queues Free: 10,000 operations/day, 24 h retention | Two messages per submit (work and watchdog) plus retries; the hourly sweep re-sends from the database |
| Workers KV Free: 1 GB stored, 100,000 reads and 1,000 writes a day (ADR-064) | Two writes per file: about 500 uploads a day; clean up test files with a script |
| Gemini free tier | Daily call cap, concurrency 2, pacing; numbers recorded after S3. Files uploaded to the Files API are deleted after scoring (the provider also expires them after 48 h); a weekly script lists leftovers. Only fictional or public assets (ADR-022) |
| Sentry: 5,000 errors per month | Sample noisy errors; do not report expected validation failures |
| GitHub Actions minutes | Deploy only; heavy checks on the gatekeeper |

## 8. Runbooks (short)

**Model provider down or quota out**
1. Versions arrive in `scoring_failed` with a clear message.
2. Check the provider status and the daily cap counter.
3. If it is quota, wait for the reset (midnight Pacific for Gemini) or switch `LLM_PROVIDER` per ADR-022.
4. The Maker who prepared the version, or an Admin, presses **Retry** (only on the asset's latest version); a new round runs for the failed checks only and finished results are kept.

**Version stuck in `scoring`**
1. The watchdog message should fail it at 10 minutes; the hourly sweep is the backstop. If neither did, check the queue consumer and Sentry.
2. Run `scripts/sweep` by hand; it moves the version to `scoring_failed`.
3. Add a regression test.

**Database cold or unavailable**
1. First request after idle is slow; retry.
2. If Neon is down, the app shows a maintenance message; no writes are lost because nothing is written.

**Bad deploy**
1. Roll back the Worker to the previous version.
2. If a migration is involved, it is backward compatible; do not restore the database.
3. Record the cause in `PO-PM_ADR.md` if a rule changes.

**Actions minutes used up**
1. Check the usage in the organization's Settings → Billing; deploys stop too, so `main` waits for the next month.
2. If work cannot wait, a member registers their machine as a self-hosted runner (tools of `Process.md` §8.1 installed once) and the leader sets the repository variable `GATEKEEPER_RUNNER` to its label; same workflow, same checks, free minutes. Empty the variable when the month resets.

## 9. Backups and recovery

- Neon Free offers a limited restore window. Before each rehearsal and before the final demo, run `pg_dump` for prod and store it outside Neon.
- The KV namespace holds the only copy of files (ADR-064); export it before the final demo.
- Recovery target for the demo: restore from the last dump within a day; no formal RPO or RTO.

## 10. Open items

- Email sender: **Resend** free plan (ADR-042; spike S6 passed per KEM). Cloudflare Email Sending was ruled out (needs our own domain on Free). Invitation links are also shown in the app, so a refused email never blocks a user. Sign-in: invitation and password (ADR-037); watch for CPU-limit errors on sign-in during rehearsal.
- Spike Worker `bcai-spikes` and its bucket and queue must be deleted after the spikes (`spikes/README.md`).
- Gatekeeper: GitHub-hosted runners (ADR-062); watch the monthly minutes, and move to a self-hosted runner if a member's machine with ≥ 16 GB RAM becomes available.
- Custom domain: not planned (no cost); everything runs on `workers.dev`.
- Whether to add a status page (can be a simple `/status` route reading counters).
