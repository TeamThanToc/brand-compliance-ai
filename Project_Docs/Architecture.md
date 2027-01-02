# Architecture — Brand Compliance AI

**Status:** v0.2 (Stage 2, revised 2026-12-07 after review) · **Owner:** KEM (PO/PM) · **Inputs:** `PRD.md` v0.3, `PO-PM_ADR.md`
Related: `Data.md`, `AI-ML.md`, `Cybersecurity.md`, `QA-Testing.md`, `DevOps-SRE.md`.

**What changed in v0.2:** draft/submit step and one version in flight (ADR-027); rule packs (ADR-028); N/A results and score gates (ADR-029); Escalate and idempotent decisions (ADR-030); multi-role with per-version separation (ADR-031); release gates and manifest (ADR-032); model file transfer through the provider's file store (ADR-033); integrity checked by R2, not by Worker CPU (ADR-034); background timing that does not keep the database awake (ADR-035).

---

## 1. Drivers

Ranked by what the client evaluates and what hurts most when wrong.

| # | Quality attribute | Why | Architecture response |
|---|---|---|---|
| 1 | **No false pass or release** | A miss is costly; the model only advises | Human decision on every version; score gates; release gates checked in one transaction; rules enforced in code **and** database |
| 2 | **Complete, readable history** | "Who approved which file, against which rules, when" | Append-only history; every result pinned to file hash, rule pack version, model and prompt version; readable ids |
| 3 | **Explainability** | A number alone cannot be reviewed | Rule catalogue with codes and page; quotes verified by code; evidence location per finding |
| 4 | **Resilience of AI calls** | Models are slow and fail | Database-backed runs, queue with delayed retries, watchdog, `scoring_failed` + Retry |
| 5 | **Server-side authorization** | Roles must be enforced, not hidden | One authorization layer, per-version separation of duties, denied attempts recorded |
| 6 | **0 VND** | Team constraint | Cloudflare Workers, Workers KV for files (ADR-064), Queues; Neon; Gemini free tier; nothing that keeps paid-by-time resources awake |
| 7 | **Demo reliability on free tiers** | A live demo | Spikes before the freeze; provider switch; warm-up routine |
| 8 | **Six members in parallel** | Process constraint | Vertical slices, module ownership, contracts as code, Neon branch per task |

## 2. Decisions at a glance

| Area | Decision | ADR |
|---|---|---|
| Runtime | One Cloudflare Worker serves the React SPA (static assets) and the Hono API on one origin; the same Worker consumes the queue and runs the cron | 014, 025 |
| Data and jobs | Neon Postgres + Drizzle. `check_run` rows are the job state; Cloudflare Queues delivers work and delayed retries | 015, 035 |
| Auth | Better Auth in our database; roles per campaign; org admin for platform tasks | 016, 031 |
| Files | Workers KV (ADR-064; R2 until then), reached only through the Worker after authorization; the browser's SHA-256 is recorded with each file. KV does not verify it the way R2 did; a size check refuses a truncated upload | 017, 026, 034, 064 |
| AI | Gemini API, free tier, fictional data only; three calls per version (one per check) sharing one uploaded file; rule packs of Admin-approved rules; score gates in code | 018, 019, 022, 028, 029, 033 |
| Review and release | Draft → submit; Approve / Reject / Override / Escalate; release gates and manifest | 027, 030, 032 |
| Delivery | Wrangler config + GitHub Actions; Sentry + Cloudflare logs | 020, 021 |

## 3. System context

```
              Browser: Maker / Checker / Admin / Org admin  (React SPA)
              • computes SHA-256 of the file before upload (Web Crypto)
                                   │ HTTPS · same origin · cookie session
┌──────────────────────────────────▼──────────────────────────────────────────┐
│ Cloudflare Worker "bca" (TypeScript)                                        │
│  fetch():     static assets · Hono API /api/*                               │
│  queue():     scoring consumer · rule-extraction consumer · watchdog        │
│  scheduled(): hourly backstop sweep                                         │
└──┬────────────────┬──────────────────┬─────────────────┬────────────────┬───┘
   │ SQL            │ R2 binding       │ Queue binding   │ HTTPS          │ HTTPS
┌──▼─────────┐ ┌────▼─────────┐  ┌─────▼──────┐  ┌───────▼────────┐ ┌─────▼──────┐
│ Neon       │ │ R2           │  │ CF Queue   │  │ Gemini API     │ │ Sentry ·   │
│ Postgres   │ │ assets,      │  │ "work"     │  │ • Files API    │ │ Resend     │
│ (app data, │ │ guidelines,  │  │ (+ delayed │  │ • generate     │ │ (email)    │
│  auth)     │ │ marks, raw,  │  │  messages) │  │   (JSON schema)│ │            │
│            │ │ exports      │  └────────────┘  └────────────────┘ └────────────┘
└────────────┘ └──────────────┘
```

One origin (`*.workers.dev`) keeps session cookies first-party and removes CORS (ADR-025).

## 4. Code layout (pnpm monorepo)

```
apps/web/             React + Vite + TypeScript (UI library chosen at Stage 4)
apps/api/             Worker entry: Hono routes, queue consumers, cron
packages/contracts/   Zod schemas → OpenAPI (shared by web and api; oasdiff in CI)
packages/db/          Drizzle schema, SQL migrations, triggers, query helpers
packages/domain/      Pure logic, no I/O: state machine, release gates, score gates,
                      permission matrix, separation-of-duties rules
packages/llm/         LlmProvider interface, Gemini adapter, prompt files, output schemas
fixtures/             Mock data and seeds (same schemas as the API)
evals/                Golden set, expected results, runner
scripts/              provision, gatekeeper, sweep, export
```

`packages/domain` holds every rule that decides an outcome, so it can be unit-, property- and mutation-tested without a database.

## 5. Version state machine

| From | To | Trigger | Who | Guard |
|---|---|---|---|---|
| — | `draft` | New version uploaded | Maker | No version of the asset is `draft`, `scoring` or `in_review` (one version in flight, ADR-027 refined by ADR-043). An `approved` version may be followed by a new one; it is then superseded |
| `draft` | `draft` | Edit submission record | Maker (preparer) | File cannot change; only metadata |
| `draft` | `discarded` | Discard | Maker (preparer), Admin | Never scored; kept in history |
| `draft` | `scoring` | **Submit** | Maker (preparer) | Channel and intent set; campaign active; rule pack resolved for the channel |
| `scoring` | `in_review` | All applicable runs settled with a result | System | — |
| `scoring` | `scoring_failed` | A run exhausts retries, or the watchdog fires | System | — |
| `scoring_failed` | `scoring` | **Retry** | Maker (preparer), Admin | The version is still the asset's latest; new run for each failed check; finished results are kept |
| `in_review` | `in_review` | Override, Escalate, Confirm N/A | Checker ≠ preparer | Override only where the rule allows it, with evidence |
| `in_review` | `approved` | Approve | Checker ≠ preparer | No FAIL left after overrides; every N/A confirmed |
| `in_review` | `rejected` | Reject with comment | Checker ≠ preparer | — |
| `approved` | `released` | Release | Admin ≠ preparer, ≠ approving Checker | Release gates (§8) |
| `approved` | `rejected` | Reject with reason (ADR-038) | Admin ≠ preparer | Reason required; the Maker answers with version n+1 |

`rejected`, `discarded` and `released` are terminal. **Latest version** = the highest-numbered version of the asset that is not `discarded` (ADR-043); an `approved` version that is not the latest is shown as *superseded*. Every transition is checked in `packages/domain` **and** by a database trigger (`Data.md` §4).

## 6. Check runs and results

- On **Submit**, the system resolves the campaign's rule pack for the version's channel and creates one run per check. If no rule in the pack applies to the version's channel and intent, the run is created as **N/A** with the reason; no model call is made.
- A run ends in `succeeded` (with one result), `na`, or `failed` (technical error, no score).
- A **result** stores the raw model score, the final score after gates, the band, the reason, uncertainty, findings and the versions used (`AI-ML.md` §4).
- **Overall result** of a version = lowest band among non-N/A checks (ADR-007, ADR-029).

## 7. Scoring job design

The database is the source of truth; the queue only delivers work (Queues Free: 10,000 operations/day, 24 h retention, about 3 operations per message).

1. **Submit.** One transaction: version → `scoring`, runs inserted (`pending` or `na`), audit row. After commit: send one message `{versionId}` and one **watchdog** message `{versionId}` delayed by 10 minutes. If the send fails, the API returns an error and the hourly sweep re-sends.
2. **Prepare the file.** The consumer streams the object from R2 to the **Gemini Files API** (no base64, no buffering) and stores the file handle in `provider_file`. The three checks reuse it; it is deleted after the version settles (ADR-033).
3. **Run checks.** For each `pending` run: take a lease with a conditional update (`running`, `lease_until = now() + 150 s`, `attempts + 1`). Call the model with a 90 s timeout. Validate the JSON, apply score gates, insert the result and findings, mark the run `succeeded`. The three checks run in parallel within the global pacing limit.
4. **Retry.** Timeout, 429, 5xx and invalid JSON are transient: the run returns to `pending` and the consumer calls `message.retry` with exponential back-off and jitter (a 429 uses the provider's hint). Limit: 5 attempts per run (ADR-074).
5. **Fail.** After the limit the run is `failed` with an error code. When every run is settled and any failed, the version moves to `scoring_failed`.
6. **Watchdog.** At +10 minutes, if the version is still `scoring`, unfinished runs are failed with `timeout` and the version moves to `scoring_failed`. This is what guarantees "never stuck" without polling the database.
7. **Backstop sweep (hourly cron).** Re-sends work for runs left `pending` (lost message), clears expired leases, applies the watchdog rule. Hourly, not every 5 minutes, because each query wakes Neon for at least 5 minutes; a 5-minute cron would keep the database awake all month (ADR-035).
8. **Idempotency.** `UNIQUE(run_id)` on results and the lease check make duplicate deliveries harmless.
9. **Retry by a person** creates **new runs** (`round + 1`) for the failed checks; the old failed runs stay in history (NF-OP-09).

Rule extraction for a guideline uses the same queue, lease and retry pattern with its own message type.

## 8. Release gates

Checked by `packages/domain` and re-checked inside the release transaction (row locks on the version and the asset), so two Admins cannot release twice (NF-OP-08):

1. Version status is `approved`.
2. The version is the asset's **latest** version, discarded versions aside (WF-03: no release of v2 when v3 exists; ADR-043).
3. The file store's checksum equals the hash recorded at upload (under ADR-064 this is the hash declared at upload).
4. The campaign is `active` and today is not past its end date (WF-04).
5. The rule pack version used by the runs is not revoked.
6. Every allowed mark relied on by Check 01 is still within its validity.
7. The releaser is an Admin of the campaign and is neither the preparer nor the approving Checker.

Passing writes the **release manifest** (`REL-…`: campaign, asset and version, hash, approval id, pack version, who, when), locks the version, queues the notification and the export. Failing writes a `release_blocked` history row with the gate that failed; nothing is released.

## 9. Key flows

**Prepare and submit.** Browser computes SHA-256 → `POST /api/assets/:id/versions` streams the file; the Worker checks role, one-in-flight rule, size, magic bytes, then `R2.put` with the SHA-256 so R2 rejects a mismatch (ADR-034) → version `draft` → Maker fills the submission record → `POST /api/versions/:id/submit` → `scoring`.

**Review.** Queue = `in_review` versions in campaigns where the user is Checker, excluding versions they prepared; ordered by review deadline, then worst result, then age. Each decision request carries the version id and an idempotency key; if the version changed since the screen loaded, the API answers 409 and the UI reloads.

**Escalation.** Sets an escalation flag on the version (it stays `in_review`), notifies the campaign Admins, and appears in their escalation list.

**Release.** See §8. Export = released file + manifest (JSON and a readable PDF or HTML summary).

**Rule pack publishing.** Org admin uploads a guideline → extraction proposes rules (`AI-ML.md` §3) → org admin edits and approves → assembles a pack (`NF-PACK-SG-DIGITAL@1.0.0`) from approved rules, MAS passages and QA cases → publishes. Changing a rule means a new pack version; versions already scored keep the pack they used.

## 10. Cross-cutting rules

- **Authorization:** one layer for every route: `requireCampaignRole`, `requireNotPreparer`, `requireNotApprover`, `requireOrgAdmin`. Denied decision and release attempts are written to history with the reason (NF-OP-02).
- **Validation:** Zod at the edge; the same schemas produce OpenAPI.
- **Errors:** one shape `{code, message, requestId}`; raw model errors never reach the UI.
- **Idempotency and concurrency:** idempotency keys on upload, submit, decisions and release; optimistic checks on version status.
- **Readable ids:** `AS-101`, `APR-013`, `REL-021`, `CLM-014`, `RUN-…` beside UUIDs.
- **Time:** UTC `timestamptz`; campaign end dates evaluated in Singapore time (stated in the UI).
- **Logging:** ids and status only; never file contents, prompts or tokens.
- **Feature flags:** OpenFeature with a flags table; unfinished modules stay off in production.

## 11. Free-tier constraints and their design consequences

| Constraint | Consequence |
|---|---|
| Workers Free: 10 ms CPU per invocation; waiting on network does not count | No parsing, hashing or base64 of files in the Worker. Files are streamed; hashing is done by the browser (verified by R2 until ADR-064; recorded only with Workers KV); model calls are network waits. One API request shares one database connection and sends its single queries over HTTP, which costs less CPU than the WebSocket; transactions, queues and cron use the WebSocket |
| Workers Free: 100,000 requests/day | Enough; the UI refreshes with back-off instead of tight polling: counts and notifications once a minute and when the person returns to the tab |
| Queues Free: 10,000 operations/day, 24 h retention | Two messages per submit plus retries; database remains the truth; hourly sweep recovers losses |
| Neon Free: autosuspend after 5 min idle, 100 CU-hours per project per month | Nothing may query the database on a short timer: hourly sweep only, health check without database, no keep-warm. Warm up by hand before a demo |
| Workers KV Free (ADR-064): 1 GB stored, 25 MiB per value, 100,000 reads and 1,000 writes a day | About 500 uploads a day (two writes per file); over a limit the operation is refused, never billed |
| Gemini free tier: limits shown only in AI Studio; content may be used to improve Google products | Daily call cap, pacing, fictional data only, provider switch (ADR-022) |

## 12. Spikes before the `docs-v1.0` freeze

| ID | Question | Pass criterion | Reopens |
|---|---|---|---|
| S1 | Can the Worker stream a 20 MB upload to R2 with the browser's SHA-256 verified by R2, within the Free CPU limit? Are static-asset requests served without invoking the Worker? | 10/10 uploads of 20 MB succeed with no CPU-limit error; a wrong hash is rejected | 025, 026, 034 |
| S2 | Can a queue consumer stream 20 MB from R2 to the Gemini Files API and wait about 60 s for three calls on the Free plan? Do delayed messages and `retry` delays work on Free? | 10 consecutive versions scored; watchdog fires on a forced hang | 014, 033, 035 |
| S3 | Gemini free-tier RPM, TPM, RPD for the chosen model; time to score one version | Numbers recorded in `AI-ML.md`; typical version ≤ 60 s | 008, 018 |
| S4 | Rule extraction from NF-BG v1.0 | ≥ 90% of 20 hand-picked rules extracted with the right code, page and text | 019, 028 |
| S5 | Neon serverless driver: cold start and transactions from a Worker | First query after idle ≤ 3 s; interactive transactions work | 015 |
| S6 | A free email sender usable from a Worker | Sends to an unverified recipient within free limits | 011 |
| S7 | Gemini Files API: retention, delete call, size limits; inline size limit | Documented in `AI-ML.md`; delete works | 033 |
| S8 | Better Auth password hashing within the Free CPU limit | Sign-up and sign-in succeed 20/20 without CPU-limit errors; otherwise choose PBKDF2 via Web Crypto, passwordless email links or sign-in with Google | 016 |

**Results (2026-12-07).** **All spikes S1–S8 are recorded as passed, as reported by KEM from KEM's own tests (2026-12-07); the ADRs they could reopen stand.** KEM's numbers are not in `spikes/results/`. The agent's own local runs and desk checks below are kept as evidence and as warnings for rehearsal. Local `wrangler dev` does not enforce the Free CPU limit.

| ID | Status | Finding |
|---|---|---|
| S1 | **Passed** (KEM) · agent local run: works | R2 accepts the browser's SHA-256 as a hex string and **rejects a mismatch** (error 10037, both hashes shown). `head()` returns the stored SHA-256, so the release gate does not read the file. 20 MB uploads took about 3 s locally. The body must carry `Content-Length` (R2 refuses streams of unknown length) |
| S2 | **Passed** (KEM) · agent local run: queue timing works | Watchdog delayed message arrived at exactly 120 s; `message.retry({ delaySeconds: 30 })` re-delivered after 30 s. Docs: delays up to 24 h on Free; retention 24 h on Free; up to 100 retries; consumer wall time 15 min |
| S3 | **Passed** (KEM) | Exact RPM, TPM and RPD for the chosen model are still to be copied from AI Studio into `AI-ML.md` §6 |
| S4 | **Passed** · step A by the agent, step B (KEM) | pdf.js + a template parser extracted 68/68 NF-BG rules with all sections and pages, no model call. Leads to proposed ADR-036 |
| S5 | **Passed** (KEM) | Docs: Free = 100 CU-hours and 1 GB per project, 10 branches including the root, autosuspend after 5 min (cannot be turned off) |
| S6 | **Passed** (KEM) | Desk check: **Cloudflare Email Sending on Workers Free sends only to verified addresses and needs our own domain on Cloudflare DNS**, so it is not the sender. The sender KEM tested is recorded in `DevOps-SRE.md` §10 |
| S7 | **Passed** (KEM) | Docs: files kept 48 h, 2 GB per file, 20 GB per project, delete call available |
| S8 | **Passed** (KEM) · **warning** from the agent's local run | Better Auth 1.7 uses native scrypt (N = 16384, r = 16) on Workers; one hash or verify took about 260 ms of CPU-bound time locally, far above 10 ms. **Rehearsal check:** watch sign-up and sign-in for CPU-limit errors (error 1102); if they appear, switch per Q13 |

## 13. Alternatives rejected

- **Node server + pg-boss on a free host:** free hosts sleep; a 30–60 s cold start in a demo is avoidable.
- **Next.js on Cloudflare:** long jobs and queues are awkward; adapter still moving.
- **Cloudflare D1:** weaker constraints and triggers for the history and lock rules; no per-member branches.
- **Supabase:** projects pause when idle; harder branching for six members.
- **Pages + separate API Worker:** cross-site cookies and CORS for no gain.
- **Inline base64 file in each model call:** costs Worker CPU, inflates size by about a third, and sends the file three times.
- **5-minute database sweeper:** would keep Neon awake (about 180 CU-hours/month at the minimum size, above the 100 included).

## 14. Open items for the SRS

- Q10–Q15 are closed (ADR-037 to 041); the SRS carries them as requirements.
- The exact list of channels and intents, and which checks each one triggers, is fixed in the SRS.
