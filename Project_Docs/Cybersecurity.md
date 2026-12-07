# Cybersecurity — Brand Compliance AI

**Status:** v0.3 (Stage 4 review, 2026-12-07) · Baseline accepted as ADR-023
Related: `Architecture.md`, `Data.md`, `AI-ML.md`, `DevOps-SRE.md`.

**What changed in v0.2:** separation of duties per version for people holding several roles; denied attempts recorded; release gates; org admin; landing links never fetched; pdf.js hardening; integrity checked by R2; sign-in hashing risk on the Workers Free CPU limit (S8).

**What changed in v0.3:** accepted risk AR-1 — the PDF page count is reported by the browser and is advisory (ADR-054).

---

## 1. What we protect and from whom

| Asset | Why it matters |
|---|---|
| Decision and release integrity | The product's promise and the client's audit evidence |
| Unreleased artwork, claim evidence, guidelines | Disclosure of unreleased campaigns and internal terms |
| Role assignments and rule packs | A wrong role or a tampered rule breaks the control |
| API keys and database credentials | Quota theft, data access |
| Released files and their hashes | The printed file must be the approved file |

**Threat sources:** a member acting beyond their role, including a person who holds two roles in one campaign; an uploader trying to get a bad asset through (prompt injection, malformed files, misleading captions); an outsider with a leaked link or stolen session; a leaked secret; a careless agent with production access.

## 2. Threats and controls

| # | Threat | Control | Verified by |
|---|---|---|---|
| T1 | Role bypass: calling an endpoint the role does not allow | One server-side authorization layer; roles read from `campaign_member`, never from the client | Role × endpoint matrix test |
| T2 | Self-approval, including by a person who holds Maker and Checker roles | Per-version separation: preparer cannot decide or release; approving Checker cannot release. API **and** database triggers. Denied attempts recorded with the reason (NF-OP-02, WF-01) | API and direct-SQL tests |
| T3 | Tampering with history, results or releases | App role is insert-only on `check_result`, `finding`, `decision`, `release`, `audit_event`; triggers raise on update and delete; released versions locked | Update/delete tests |
| T4 | Releasing the wrong file or a stale approval | Release gates in one transaction: latest version, hash match, campaign active, pack not revoked, marks valid, separation of duties (NF-OP-07/08, WF-03/04) | Gate tests |
| T5 | Prompt injection in artwork or caption | Data parts only, static prompts, schema-only output, no tools, gate G7 (`AI-ML.md` §5) | Injection cases in the golden set |
| T6 | Invented or misquoted rules | FAIL only with a verified quote from an approved rule in the run's pack (gates G1, G3) | Quote-verified rate |
| T7 | Tampered rule set | Rules approved by org admins; published packs immutable; changes create a new pack version, recorded in history | Trigger tests |
| T8 | Malicious or malformed files (disguised type, oversized, PDF exploits) | Magic-byte check, ≤ 20 MB, ≤ 20 pages (page count reported by the browser, advisory: AR-1); no file parsing or rendering on the server; images shown as images; PDFs shown with a current pdf.js with `isEvalSupported: false` (CVE-2024-4367 class), in a sandboxed frame; `X-Content-Type-Options: nosniff`; downloads with `Content-Disposition: attachment` | Upload tests with polyglot, oversized and corrupt samples |
| T9 | Link leakage | Bucket not public; random keys; links go through a Worker route that checks the session and a signature bound to user and version, valid 5 minutes; no file URLs in logs | Expired and foreign-link tests |
| T10 | Session theft, CSRF, XSS | Cookie sessions `HttpOnly`, `Secure`, `SameSite=Lax`; one origin; origin check on state-changing requests; strict CSP without inline scripts; model text and captions rendered as text, never HTML | Header tests; Semgrep |
| T11 | Password attacks and weak passwords | Invitation only, no open sign-up (ADR-037); rate limit on sign-in; password policy; invitation links single-use and expiring. If rehearsal shows CPU-limit errors on hashing, fall back per ADR-037 | Rate-limit test; expired and reused invitation tests |
| T12 | Invitation abuse | Single-use hashed token, expiry, roles fixed at invite, Admin only; expired invitations refused (NF-OP-02 test case) | Tests |
| T13 | Server-side request forgery through links | The system **never fetches** landing links, claim source URLs or any user-supplied URL; links are stored as text and shown with `rel="noopener noreferrer"` | Code review rule; Semgrep |
| T14 | Secret leakage | Secrets only in Wrangler and GitHub secrets; Gitleaks in pre-commit and CI; `.dev.vars` ignored by git | Gitleaks |
| T15 | Data leaving the boundary | Fictional-only demo data, upload notice, no identifiers in prompts, provider switch; files deleted from the provider after scoring (ADR-022, ADR-033) | Prompt snapshot test; deletion test |
| T16 | Quota abuse and cost | Per-user upload rate limit; daily call cap; concurrency cap | Cap test |
| T17 | Vulnerable dependencies and insecure code | OSV-Scanner, Dependabot alerts, lockfile; Semgrep CE; review by an agent from another vendor | CI |
| T18 | An agent or member with production rights makes a destructive change | Neon and Cloudflare MCP limited to dev; production deploys only from CI; migrator role only in CI | Access review before the freeze |

**Accepted risks**

| ID | Risk | Why accepted | Limits on the damage |
|---|---|---|---|
| AR-1 | A PDF with more than 20 pages gets through when someone sends a false page count from a modified browser (ADR-054) | The server does not parse PDFs (T8: no file parsing on the server), so it cannot count pages itself; uploads are invitation-only members of the demo team | The server still enforces type (leading bytes) and size (≤ 20 MB); a longer PDF only costs more model tokens on one call, which the daily call cap (T16) and the provider's own file limits bound; the reviewer sees the real pages in the viewer |

## 3. Authorization matrix

Roles are per campaign; one person may hold several. Columns show what the **role** allows; the separation rules below override it for a given version.

| Action | Maker | Checker | Admin | Org admin |
|---|---|---|---|---|
| View campaign, assets, results, history | ✔ | ✔ | ✔ | ✔ |
| Create version, edit submission record, submit, discard draft | ✔ | — | discard only | — |
| Retry failed scoring | ✔ (own) | — | ✔ | — |
| Review queue; approve, reject, override, escalate, confirm N/A | — | ✔ | — | — |
| Handle escalations, release, reject an approved version (ADR-038), export | — | — | ✔ | — |
| Manage members and roles, allowed marks, campaign settings | — | — | ✔ | ✔ |
| Create campaigns | — | — | — | ✔ |
| Upload guidelines, approve rules, publish or revoke rule packs | — | — | — | ✔ |

**Separation of duties per version:** the preparer cannot decide on or release that version; the approving Checker cannot release it. A user with no membership in a campaign gets 404 (existence not leaked). The matrix lives in `packages/domain` and drives both the API and the UI.

## 4. Data protection

- Every upload is treated as confidential.
- HTTPS only, HSTS. R2 and Neon encrypt at rest; no extra application-level encryption in the demo.
- **Sent to the model:** the asset file, caption, claim text, applicable rule text, static prompts. **Never sent:** names, emails, user ids, campaign names, claim evidence files.
- **Provider terms:** free-tier content may be used to improve Google products and read by reviewers (verified 2026-12-06). Mitigation: fictional data only (ADR-022). Re-check terms at any provider or plan change.
- Logs contain ids, status and error codes only.
- Viewing and downloading history and evidence follow campaign membership (NF-OP-10).

## 5. Secure working rules for people and agents

1. Never commit `.env`, `.dev.vars`, keys, dumps or exports; a hook blocks commits that Gitleaks flags.
2. No new dependency without a PR note: why, size, licence, maintenance.
3. Changes to permission, separation, state or gate logic in `packages/domain` update their tests in the same PR.
4. No agent runs in "skip all confirmations" mode on a machine holding real secrets.
5. PRs touching auth, authorization, uploads, prompts, gates or history tables get a review by an agent from another vendor and a human.
6. Neon MCP and Cloudflare MCP get dev-project rights only.

## 6. Incident basics for the demo

- **Key leaked:** rotate in AI Studio and Wrangler secrets, redeploy, record in `PO-PM_ADR.md`.
- **Wrong release suspected:** compare the manifest hash with R2's stored checksum; history shows who and when; blocked attempts show what was refused.
- **Provider misbehaves:** set the daily cap to 0 or switch provider by configuration.

## 7. Open items

- Q11–Q13 closed: Admin may reject an approved version (ADR-038); keep all data, clean-up script at the end (ADR-041); invitation and password (ADR-037).
- Whether someone outside the team reviews this threat model before the freeze.
