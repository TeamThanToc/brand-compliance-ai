# AGENTS.md — Brand Compliance AI

Rules for every coding agent (Claude Code, Codex, Antigravity) and every person on the team. This file is short on purpose: the facts live in `Project_Docs/`.

## Read in this order

1. This file.
2. `Project_Docs/Ownership.md`: your slot, its touch zone, and who owns what you need.
3. The module file of your task in `Project_Docs/Modules/`: the FR, its details and its acceptance criteria.
4. `Project_Docs/Process.md`: task loop, pull requests, the gatekeeper, conflicts.
5. Other documents only when the task needs them: `SRS.md` (NFRs, error codes), `Data.md`, `Architecture.md`, `UX-UI.md`, `AI-ML.md`, `QA-Testing.md`, `Cybersecurity.md`, `DevOps-SRE.md`, `PO-PM_ADR.md`.
6. `Member_Docs/<name>/` only when needed. If it disagrees with `Project_Docs/`, stop and ask.
7. `Current_Task_Docs/<task>/`: notes for the current task only (not committed).

## Hard rules

1. **Documents are the source of truth.** If the code must differ from a document, stop and ask. The document changes first, in a pull request the PO/PM approves.
2. **Ask before you assume.** At the first unclear point, ask one short question with two or three options. Record the answer in your `Member_ADR.md`; a decision that affects others goes to the PO/PM for `PO-PM_ADR.md`.
3. **Stay in your touch zone** (`Ownership.md` §3). A change outside it goes to its owner. Contract changes use the contract lane, migrations the migration lane (`Process.md` §6, §7).
4. **Protected files need PO/PM approval:** `Project_Docs/` (except regenerating `AC.md`), `AGENTS.md`, `.github/`, `scripts/gatekeeper/`, `scripts/gen/`, root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`.
5. **Tests first, from the acceptance criteria.** Each test names its AC code in its title, for example `it("AC-ASSET-01.2 refuses a 21 MB PDF", …)`. Never delete, skip or weaken a test to make a check pass.
6. **Never edit generated files** (they start with `GENERATED`, plus `packages/contracts/openapi.json`, `Project_Docs/AC.md` and `packages/db/migrations/meta/`). Run `pnpm gen`, `pnpm docs:ac` or `pnpm db:generate` instead.
7. **No secrets anywhere.** `.dev.vars` and `.env*` are git-ignored. Never put a key, password or token in chat, code, docs or logs. Neon and Cloudflare MCP servers point at dev only.
8. **Fictional demo data only in the repository** (ADR-022, ADR-066): `@example.com` emails and the Nera sample files in code, seed, fixtures, tests and documents. The real demo participants' emails exist only in the production database, entered through the app.
9. **`main` is the leader's to merge (ADR-069).** Work on a branch. The leader, or an agent the leader tells to in that session, merges or pushes it to `main` once the local checks pass; the gatekeeper is optional. Never force-push `main`.
10. **People are named or "they".** Never guess anyone's pronouns.

## Commands (repository root)

On PowerShell 5.1, type `pnpm.cmd` instead of `pnpm` if `.ps1` scripts are blocked. Run each command on its own line.

| Command | What it does |
|---|---|
| `pnpm install` | Install the workspace (pnpm, ADR-058) |
| `pnpm gen` | Regenerate the registries and `openapi.json` after changing a contract or schema file |
| `pnpm typecheck` · `pnpm test` · `pnpm lint` | Checks for every package |
| `pnpm fixtures:validate` | Validate the mock data against the contracts |
| `pnpm docs:ac` · `pnpm docs:check` | Regenerate `AC.md`; check document references |
| `pnpm db:generate` | Generate a migration from `packages/db/src/schema/` (`-- --custom --name <module>_<rule>` for a trigger) |
| `pnpm gatekeeper:checks` | Run the gatekeeper's checks on your machine before labelling a PR `ready` |

## Where code goes

Each slot owns folders named after its modules (full table in `Ownership.md` §3):
`apps/api/src/modules/<module>/`, `apps/web/src/modules/<module>/`, `packages/domain/src/<module>/`, `packages/contracts/src/{schemas,routes}/<module>.ts`, `packages/db/src/schema/<module>.ts`, `e2e/ucNN-*.spec.ts`.

## Language

Documents, code, comments and commit messages are in English (ADR-004).
