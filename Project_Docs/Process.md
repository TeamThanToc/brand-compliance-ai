# Process — Brand Compliance AI

**Status:** v1.0 (Stage 5, 2026-12-07) · **Decisions:** gatekeeper on a self-hosted runner (ADR-055), slots (ADR-056), module assignment (ADR-057), pnpm (ADR-058); working defaults S-01 … S-14 in §15 (ADR-059)
Related: `Ownership.md` (who owns what), `AGENTS.md` (rules for agents), `DevOps-SRE.md` (pipeline and runbooks), `QA-Testing.md` (test layers).

How seven people, or one person with several agents, change the code in parallel without stepping on each other. Every change reaches `main` through one door: the gatekeeper.

---

## 1. Modes and sessions

- **Team mode:** the team works together in a session of 4–6 hours. The gatekeeper machine is on for the whole session; the leader is present to approve document changes and settle spec conflicts at once.
- **One-person mode:** one person runs several agents (Claude Code, Codex, Antigravity). Each agent fills a slot in `Ownership.md`, with its own worktree, branch and touch zone, and still opens pull requests through the gatekeeper.
- Outside a session, pull requests wait. An urgent merge uses the fallback in §8.6.

## 2. Accounts, access and secrets

| Who | GitHub access | How they work |
|---|---|---|
| Leader (KEM) | Admin of the organization | Approves `Project_Docs/` and protected files; settles spec conflicts |
| Gatekeeper account | Write on the repository; the only account that merges | Runs the self-hosted runner and Codex CLI on the gatekeeper machine |
| Slot holders | **Triage** (can label, cannot push) | Work on a fork of the private repository; open pull requests from it |

- The organization setting **"Allow forking of private repositories"** is on, and **"Run workflows from fork pull requests"** is on for private repositories, so the gatekeeper workflow sees fork pull requests.
- `main` is protected by access, not by branch protection: only the gatekeeper account and the leader can write (GitHub Free has no rulesets or merge queue for private repositories).
- Each person creates their own accounts and enters their own keys; nobody types another person's password or token, and agents never do.

| Secret | Where it lives | Used by |
|---|---|---|
| `GATEKEEPER_TOKEN` (fine-grained token of the gatekeeper account: contents, pull requests, issues) | GitHub Actions secret | Gatekeeper merges, labels, comments |
| `CI_DATABASE_URL` (Neon dev project, `ci` branch) | GitHub Actions secret | Database and integration tests |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions secrets | `deploy.yml` on GitHub-hosted runners only |
| `DEV_DATABASE_URL_MIGRATOR`, `PROD_DATABASE_URL_MIGRATOR` | GitHub Actions secrets | Migrations before each deploy, in `deploy.yml` |
| `GEMINI_API_KEY`, `RESEND_API_KEY`, `BETTER_AUTH_SECRET`, `SENTRY_DSN`, `DATABASE_URL` (app role) | Wrangler secrets per environment; `.dev.vars` locally | The Worker |

All GitHub secrets are **repository** secrets: GitHub Free gives private repositories neither environment secrets nor organization secrets. A secret reaches a job only when the workflow file on `main` names it, and only the leader and the gatekeeper can change `main`, so pull request code never sees one. Only accounts with write access can start `deploy.yml` by hand, and its production job also checks that the person is in `LEADER_LOGINS`.

| Repository variable (not secret) | Value | Used by |
|---|---|---|
| `LEADER_LOGINS` | Comma-separated GitHub logins of the leader (no spaces) | Gatekeeper (approval of protected files), production deploy |
| `GATEKEEPER_LOG_ISSUE` | Number of the merge log issue | Gatekeeper |
| `GATEKEEPER_RUNNER` | Empty (= `gatekeeper`, the self-hosted runner) or `ubuntu-latest` (§8.6) | Gatekeeper |
| `GATEKEEPER_AGENT_CMD` | Command that starts Codex CLI on a trivial rebase conflict; empty = return every conflict | Gatekeeper |
| `DEV_APP_URL`, `PROD_APP_URL` | Public URL of each environment | Smoke test after deploy |

One-time repository setup by the leader: create the labels with `node scripts/gatekeeper/setup-labels.mjs`, open the merge log issue, then set the secrets and variables above. `pnpm install` points Git at `scripts/hooks/`, whose pre-commit hook runs Gitleaks on staged files when it is installed.

## 3. The task loop

1. **Issue.** The leader or the slot holder opens a GitHub issue: FR codes, slot, touch zone (folders, tables, routes it will touch), and whether it needs a contract change or a migration.
2. **Worktree and database branch.** `git worktree add ../bcai-<issue> -b <slot>/<issue>-<short-name>` and a Neon branch `task-<issue>` from the dev project. Delete both when the pull request merges.
3. **Read.** The agent reads `AGENTS.md`, then `Ownership.md`, then the FR and its acceptance criteria in the module file.
4. **Tests first.** Write the tests from the acceptance criteria; each test title starts with its AC code (`AC-ASSET-01.2 …`). Then write code until they pass.
5. **Try it on localhost.** The holder runs the flow by hand.
6. **Regenerate.** `pnpm gen` if a contract or schema file changed; `pnpm docs:ac` so `AC.md` shows the new tests.
7. **Check locally.** `pnpm gatekeeper:checks` runs the same checks as the gatekeeper.
8. **Rebase and open the pull request** on the latest `main`, using the template (§4).
9. **Label `ready`.** From here the gatekeeper takes over. A returned pull request comes back with the label `returned` and a comment with the log; fix it and label `ready` again.

## 4. Pull requests

- **Title:** `FR-ASSET-01: upload a new version` (FR codes first).
- **Size:** one FR, or a few FRs of one slot that only make sense together.
- **Body (template `.github/pull_request_template.md`):** slot; FR and AC codes; touch zone; contract change yes/no; migration yes/no; feature flag; how it was tested; review by another vendor's agent.
- **Merge:** squash merge by the gatekeeper, so `main` has one commit per pull request.
- **Labels:** `ready`, `returned`, `need-PO`, `contract`, `migration`, `docs`.

## 5. Review before `ready`

A pull request is reviewed by an agent from **another vendor** than the one that wrote it (Cybersecurity T17): code by Claude Code is reviewed by Codex or Antigravity, and so on. The reviewer checks the acceptance criteria, the touch zone and the tests; findings are fixed before the `ready` label. The holder stays responsible for the change.

## 6. Contract lane

The contract is `packages/contracts/` (schemas and the route table) and the generated `openapi.json`.

1. A contract change gets its own pull request with the label `contract`, before any implementation that needs it.
2. **Additive changes only** (new route, new optional field, new enum value at the end). The gatekeeper runs `oasdiff breaking` against `main`; a breaking change is returned unless the leader approves it with the `contract` label and every affected slot has agreed in the issue.
3. Implementation pull requests rebase on top once the contract pull request is merged.

## 7. Migration lane

1. Only **one pull request with a migration** is open at a time (label `migration`). Ask in the session channel before starting one.
2. Table changes: edit your file in `packages/db/src/schema/`, then `pnpm db:generate`. Triggers and grants: `pnpm db:generate -- --custom --name <module>_<rule>` and write the SQL by hand.
3. **Expand first, contract later** (`Data.md` §9): add columns and tables in one release, remove old ones in a later one. Destructive changes need PO/PM approval.
4. The gatekeeper lints every migration with Squawk and applies it to the `ci` branch before the tests.

## 8. The gatekeeper (ADR-055)

### 8.1 Setup

- A member's machine with at least 4 cores, 16 GB RAM, an NVMe SSD, Linux or WSL2, on during sessions.
- A GitHub Actions **self-hosted runner** registered to the repository with the label `gatekeeper`, running as its own OS user.
- Installed once on that machine: Node 22+, pnpm, Git, GitHub CLI, Playwright browsers, Gitleaks, Semgrep, OSV-Scanner, oasdiff, Squawk, Codex CLI (signed in with the gatekeeper account's ChatGPT plan).
- The machine holds no production secrets. The gatekeeper job is given only `GATEKEEPER_TOKEN` and the Neon `ci` branch URL; the production secrets are named only in `deploy.yml`, which runs on GitHub-hosted runners.

### 8.2 The loop

`.github/workflows/gatekeeper.yml` starts when a pull request gets the label `ready` (or by hand). It runs `scripts/gatekeeper/run.mjs` on the runner labelled by the repository variable `GATEKEEPER_RUNNER` (default `gatekeeper`). A concurrency group keeps one loop at a time. The loop takes every open pull request labelled `ready`, oldest first:

1. **Rules.** Returned if it touches `Project_Docs/` (other than the generated `AC.md`) or another protected file without an approving review from the leader, or touches files outside the slot's touch zone (`Ownership.md` §3; the slot is read from the pull request body).
2. **Rebase** onto the latest `main`. A conflict is handed to the gatekeeper agent only if it is trivial (imports, line order, lockfile); otherwise the pull request is returned.
3. **Checks on the rebased state** (§8.3). The checks run without the gatekeeper token in their environment.
4. **Green:** squash-merge (only if the head commit is still the one tested), then deploy to dev runs on GitHub-hosted runners with flags off by default.
5. **Red:** label `returned`, comment with the failing step, the end of its log and the pull requests merged since the branch was cut. This is where logic conflicts show up: each branch was green alone, the combination is not.
6. Write one line to the merge log issue (repository variable `GATEKEEPER_LOG_ISSUE`) and take the next pull request. Stop when none is left.

### 8.3 Checks

In this order; the first failure stops the run. A missing tool on the machine is a failure, not a skip.

| # | Check | Command |
|---|---|---|
| 1 | Install from the lockfile | `pnpm install --frozen-lockfile` |
| 2 | Generated files up to date | `pnpm gen:check` |
| 3 | Documents: AC table up to date, references valid | `pnpm docs:check` |
| 4 | Lint | `pnpm lint` |
| 5 | Types | `pnpm typecheck` |
| 6 | Unit, property, contract-table and integration tests | `pnpm test` |
| 7 | Fixtures against the contracts | `pnpm fixtures:validate` |
| 8 | Contract: no breaking change against `main` | `oasdiff breaking <main's openapi.json> packages/contracts/openapi.json --fail-on ERR` |
| 9 | Migrations lint, on the migration files the pull request adds or edits | `squawk <files>` |
| 10 | Migrations apply on the `ci` branch | `pnpm --filter @bcai/db run --if-present migrate` (the foundation adds the script) |
| 11 | E2E and accessibility for the main flows | `pnpm -r --if-present test:e2e` |
| 12 | Secrets in the new commits | `gitleaks git --redact --log-opts="origin/main..HEAD"` |
| 13 | Code patterns | `semgrep scan --config p/default --metrics=off --error` |
| 14 | Dependencies | `osv-scanner --lockfile=pnpm-lock.yaml` |

The list lives in `scripts/gatekeeper/checks.mjs`; this table and that file change together.

### 8.4 What the gatekeeper may and may not do

| May | May not |
|---|---|
| Rebase; resolve trivial text conflicts (imports, line order, regenerate the lockfile) | Change a member's business logic |
| Run the checks, merge, deploy behind flags | Edit, skip or delete a test to get green |
| Revert at once a commit that turns `main` red | Edit `Project_Docs/` or merge without the leader's approval where it is needed |
| Return a pull request with the reason and the log | Turn off any check |

### 8.5 After a merge

`AC.md` already shows the new tests because the pull request regenerated it (check 3). The weekly indicators in `DevOps-SRE.md` §5 come from the merge log: pull requests returned, returns per pull request, AC rows passing.

### 8.6 When the gatekeeper machine is off

See `DevOps-SRE.md` §8: the leader registers their own machine as a runner with the label `gatekeeper`, or sets `GATEKEEPER_RUNNER=ubuntu-latest` for the same workflow on GitHub-hosted runners (uses the included minutes; the workflow then installs the tools itself).

## 9. Generated and hot files

Shared registries are generated from each module's own files (ADR-057): the API route list, the UI routes and menu, the schema index, the contract index and `openapi.json` (`Ownership.md` §4). Nobody edits them by hand, so two slots adding a route never touch the same line. A pull request regenerates them; the gatekeeper checks they match.

## 10. Changing `Project_Docs/` after the freeze

1. After the tag `docs-v1.0`, every change to `Project_Docs/` is a pull request with the label `docs` and an approving review by the leader.
2. Code that needs a different behaviour waits for that document pull request.
3. The leader tags `docs-v1.1`, `docs-v1.2` … when a set of changes is merged.
4. **Exception:** `AC.md` is generated; any pull request may regenerate it with `pnpm docs:ac`, and the gatekeeper checks that it matches.

## 11. Conflict playbook

| Conflict | Who acts | What happens |
|---|---|---|
| Trivial text conflict inside the pull request's touch zone | Gatekeeper agent | Resolved during the rebase; noted in the merge log |
| Other text conflict | Pull request author | Returned; the author rebases and resolves |
| Logic conflict (each branch green alone, red together) | Pull request author, with the owner of the other change | Returned with the diff of the recent merges; the two owners agree on a fix |
| A change needed in another slot's zone | The owner of that zone | Ask in the issue; the owner makes the change or approves it in a pull request of their own |
| Breaking contract change | Leader and every affected slot | Contract lane (§6); never in an implementation pull request |
| **Spec conflict** (two requirements disagree, or code must differ from a document) | Leader only | Label `need-PO`; work on that point stops; the leader decides, records it in `PO-PM_ADR.md` and changes the document first |

No agent settles a spec conflict on its own.

## 12. Agents

- Rules for every agent are in `AGENTS.md`; `CLAUDE.md` and `GEMINI.md` only point to it.
- **Routing** (process doc): backend logic and tests mostly with Claude Code; UI mostly with Antigravity; review and the gatekeeper with Codex. A slot may choose differently, but review is always cross-vendor (§5).
- At most 5–6 MCP servers on at a time; Neon and Cloudflare MCP point at dev only.
- No agent runs in a mode that skips every confirmation on a machine that holds secrets.
- Project knowledge lives in the repository (documents, `Member_Docs/`, `Current_Task_Docs/`), not in one agent's memory.

## 13. Feature flags

Each module ships behind `<module>.enabled` (OpenFeature with the `feature_flag` table, `DevOps-SRE.md` §3), off by default in production. The leader turns a flag on after the module's E2E spec passes on dev. Flags are removed once a module is on for good (process doc, execution step 5).

## 14. Session checklist

**Start:** gatekeeper machine on, runner online; `main` green; each holder pulls `main` and picks an issue; spec questions from the last session answered.
**End:** no pull request left `ready`; merge log reviewed (returns, causes); open `need-PO` items listed for the leader; worktrees and Neon branches of merged tasks deleted; gatekeeper machine off.

## 15. Working defaults (accepted by KEM on 2026-12-07, ADR-059)

| ID | Default |
|---|---|
| S-01 | Branch names `<slot>/<issue>-<short-name>`, e.g. `m1/42-upload-version` |
| S-02 | Squash merge; pull request title starts with the FR codes |
| S-03 | Labels `ready`, `returned`, `need-PO`, `contract`, `migration`, `docs` |
| S-04 | Slot holders get Triage access and work on forks; the organization allows forks of private repositories and fork workflows |
| S-05 | Test titles start with the AC code; `AC.md` status is computed from test titles (`Written` if the test is skipped, `Passing` otherwise, since `main` only takes green merges) |
| S-06 | One Neon branch per task, named `task-<issue>`, deleted after merge; CI reuses one `ci` branch |
| S-07 | Merge log as comments on one pinned issue, not a file in the repository |
| S-08 | Uploads other than asset versions use `multipart/form-data` with a `meta` JSON part; asset versions stream raw bytes (spike S1) |
| S-09 | `GET /api/me` returns the signed-in user with campaign roles; sign-in and sign-out are Better Auth's own `/api/auth/*` routes |
| S-10 | Ids are UUID v7 generated in the app, so the database needs no extension |
| S-11 | Triggers and grants are written by the slot that owns the rule (`Ownership.md` §5), as custom migrations |
| S-12 | The repository includes the brief and sample PDFs and `File checks/`, needed by seeds and the golden set; `spec-kit/` is not committed |
| S-13 | Line endings LF for every file (`.gitattributes`), so Windows and Linux machines produce the same diffs |
| S-14 | Stage 5 exit test: each filled slot opens one pull request that adds `packages/domain/src/<module>/index.ts` with one passing test; the gatekeeper merges them all without conflict |

## 16. Stage 5 exit gate

1. KEM creates the GitHub organization (Free), the private repository, the gatekeeper account and the secrets in §2, and pushes the first commit.
2. The gatekeeper machine registers the runner and passes one run of `pnpm gatekeeper:checks` on `main`.
3. KEM tags `docs-v1.0` on the commit that holds this set of documents.
4. Each filled slot opens its test pull request (S-14); the gatekeeper merges all of them without a conflict.
