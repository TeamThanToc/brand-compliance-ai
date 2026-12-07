<!-- Title: FR codes first, for example "FR-ASSET-01: upload a new version" (Process.md §4). -->
<!-- The gatekeeper reads the Slot line below; keep it on its own line. -->

Slot: <!-- M1, M2, M3, M4, M5, M6 or Leader -->

Closes #

## What and why

- FR:
- AC covered (each test title starts with its AC code):

## Touch zone

<!-- Files stay inside your slot's paths (Ownership.md §3); generated files only through their generator. -->

- Modules / folders:
- Tables:
- Routes (operationId):

## Lanes

- [ ] No contract change — or: contract lane, issue # and every affected slot agreed (Process.md §6)
- [ ] No migration — or: migration lane, label `migration`, expand first (Process.md §7)
- Feature flag: `<module>.enabled` (off by default in production)

## How it was tested

- [ ] Tests written first from the acceptance criteria
- [ ] `pnpm gen` and `pnpm docs:ac` run (generated files committed)
- [ ] `pnpm gatekeeper:checks` passes on my machine (tools skipped here: …)
- [ ] Tried the flow on localhost

## Review by another vendor's agent (Process.md §5)

- Written with:
- Reviewed with:
- Findings fixed:

<!-- Then add the label `ready`. Protected files (AGENTS.md rule 4) also need an approving review from the leader. -->
