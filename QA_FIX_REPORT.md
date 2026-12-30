# QA fix report for the leader

Branch `fix/qa20-review` (base `8763872`), written 30 December 2026. Results below were measured on 23 December 2026. Nothing is merged into `main`.

**Status: deployed to production, not ready for acceptance.** The labels used for scoring are drafts, each file was scored once, and the CPU limit problem is still open.

## Result

20 demo files scored on production with `NF-PACK-SG-DIGITAL@1.1.0` and the measurement at Submit (ADR-071). "Stored" is the score the server keeps. Letter order: Logo, Brand, MAS. P = PASS, R = REVIEW, F = FAIL.

| Measure | Before (pack 1.0.0, no measurement at Submit) | After |
|---|---|---|
| Correct axes, stored score | 42/60 | **50/60** |
| Files with a false PASS | 6 | **0** |
| Clean files held back | 2 | 2 |
| Checks completed | 60/60 | 60/60 (one retried after `provider_error`) |

| File | Stored | Draft label | Difference |
|---|---|---|---|
| account-opening-F1.pdf | PPP | PPP | |
| account-opening-K3.pdf | PPF | PPF | |
| bank-transfer-C5.pdf | RPP | PPP | False REVIEW: Logo |
| everyday-card-H2.pdf | PRF | PFF | Brand REVIEW instead of FAIL |
| everyday-card-R8.pdf | PRR | PPP | False REVIEW: Brand, MAS |
| first-sale-A8.png | FPP | FPP | |
| first-sale-D3.png | PPP | PPP | |
| mobile-wallet-N2.jpg | PRR | PPR | False REVIEW: Brand |
| order-history-V8.pdf | RFP | PFP | False REVIEW: Logo |
| pay-in-store-P9.jpg | RPP | FPP | Logo REVIEW instead of FAIL |
| pay-in-store-W4.jpg | PPP | PPP | |
| purchase-notes-L3.png | RFP | PFP | False REVIEW: Logo |
| purchase-record-X9.png | FFP | FFP | |
| saving-goal-S6.png | PPP | PPP | |
| term-account-E7.jpg | PPR | PPF | MAS REVIEW instead of FAIL |
| term-account-Q3.pdf | PPP | PPP | |
| term-account-U6.pdf | PPR | PPF | MAS REVIEW instead of FAIL |
| transfer-guide-B7.png | PPP | PPP | |
| transfer-guide-M4.png | FPP | FPP | |
| travel-wallet-J2.jpg | FPP | FPP | |

C5, P9, V8 and L3 have a Logo REVIEW because the model asked for a manual check. The two rules added in 1.1.0 may be the reason; this is not proven, since each file ran once.

## What changed

- A write with an unknown outcome no longer says nothing was saved; the page reads the data again.
- Approving a social or web asset requires confirming each pack rule that needs a manual check (proposed ADR-070).
- The browser preflight follows `NF-` pack codes and reads every PDF page.
- Retrying an asset creation with the same key returns the first asset.
- Reads that fail with a network error or 5xx are retried twice.
- The header no longer overflows at 320 px. Source maps are off.
- A breach measured in the browser at Submit binds the stored score: violation gives 30 (G1), an unreadable page gives 70 (G5). Only rules in the pack count. No migration (ADR-071).
- The first commit of the branch also carries local changes that existed before this work (session, database pool, polling, offer disclosure). Please review them too.
- `apps/api/wrangler.jsonc` with the production KV namespace id is committed.
- Two attempts to cut Worker CPU did not help. They were rolled back and reverted.

## Needs your decision

1. **ADR-070** is running in production but is not approved and is not in `Project_Docs/`.
2. **ADR-071**: review the edits to `Project_Docs/PO-PM_ADR.md` and `Project_Docs/AI-ML.md`. They were made on a relayed approval from you.
3. **The measurement is reported by the browser.** The server accepts a submit without it, so a modified client can skip or forge it. Decide whether that is acceptable or server-side measurement is needed.
4. **Workers Free CPU limit (10 ms).** `GET /api/versions/:id` used 20 to 31 ms on the deployed code, and production returned 500 for some minutes. Options: Workers Paid (USD 5 per month, against the zero-cost constraint) or a larger rewrite of that read.
5. **Merge to `main`** (ADR-069).
6. **Acceptance** needs labels from someone independent of this work, and repeated runs.

## Production changes

- Published `NF-PACK-SG-DIGITAL@1.1.0` (16 rules): 1.0.0 plus `NF-LG-11` and `NF-VI-01`, from guideline NF-BG v1.1. The other rules in that guideline upload stay drafts.
- Campaign "Nera Q1 Launch" now maps social, web and email to 1.1.0. Print and event are unchanged.
- QA assets named `QA20`, `QA-v2`, `QA-v4`, `QA-v5` and `QA-v6` remain in that campaign. None was approved, rejected or released by this work.

## Tests

| Check | Result |
|---|---|
| `typecheck`, `test`, `lint`, `gen:check`, `docs:check`, `fixtures:validate` | Pass |
| API with database tests (local PostgreSQL 17, not Neon) | 317/317 |
| E2E on Edge, mock mode | 11/11 desktop, 11/11 mobile; run before ADR-071, not rerun |

Gaps: the web code that measures at Submit has no automated test (it was observed on production). E2E runs in mock mode, so it does not cover the preflight. The secret scan did not run locally (gitleaks is not installed).

## 30 QA items

"Test" = an automated test passes locally. "Live" = seen on production. "Code" = fix committed, not checked on its own.

| # | Item | Check | # | Item | Check |
|---|---|---|---|---|---|
| 1 | Members and invites | Live | 16 | Evidence files | DB test |
| 2 | Path back to the release | Test | 17 | Guideline PDF | Test; other browsers untried |
| 3 | Asset shows up late | Code | 18 | Times in SGT | Live |
| 4 | Enter pressed twice | Test | 19 | Wrong password | Code |
| 5 | Session expired | Test | 20 | Prototype wording | Quick look at the build |
| 6 | Licence expired | DB test | 21 | Rule hashes | Fixture test; production data not checked |
| 7 | "Email failed" | Test | 22 | Discarded draft | Code |
| 8 | Old reset link | DB test | 23 | Compare PASS 22 points | Code |
| 9 | Invite an existing user | DB test | 24 | Activity filter | Test |
| 10 | Return to a page | Test | 25 | Horizontal overflow | Fixed and deployed; checked in mock mode |
| 11 | Bad link gave 500 | Live (404) | 26 | Wrong SHA | Test |
| 12 | Revoked pack | Test | 27 | Revoke reason | Test |
| 13 | Expired campaign | Test | 28 | Past date | Test |
| 14 | Saving a past date | Test | 29 | Invite while archived | DB test |
| 15 | Leaving a draft page | Test | 30 | Invite and guideline history | DB test |

## Also open

- AI limit of 150 calls a day can stop a full 20-file run; it resets at 00:00 UTC.
- Behaviour on a real AI 429, and p50/p95 latency, are not measured.
- The INTERNAL error sentence in `UX-UI.md` still says "No changes were saved".

## Deployment and rollback

As of 23 December 2026:

| Component | Deployed | Previous |
|---|---|---|
| Worker `bcai-prod` | `abb0cc21-82ad-4bb4-bb8d-ad3949961001` | `df0853f2-48f6-4b92-8b24-e6ddf76fe802` |
| Pages `brandcai` | `ce00d560` | `9ddeaecd` |

Roll back the Worker from `apps/api`:

```sh
pnpm exec wrangler rollback df0853f2-48f6-4b92-8b24-e6ddf76fe802 --env production
```

Roll back Pages in the Cloudflare dashboard: Workers & Pages, `brandcai`, Deployments, `9ddeaecd`, Rollback.
