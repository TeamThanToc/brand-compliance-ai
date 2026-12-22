# Data — Brand Compliance AI

**Status:** v0.5 (2026-12-21) · **Stack:** Neon Postgres, Drizzle ORM, Cloudflare Workers KV for files (ADR-064; R2 before)
Related: `Architecture.md` (state machine, jobs, release gates), `AI-ML.md` (results and findings), `Cybersecurity.md`.

**What changed in v0.5:** `check_result.marks_relied_on` (migration 0006), so release gate 6 knows which allowed marks Check 01 relied on (bug report item 6).

**What changed in v0.4:** the tables are now code in `packages/db/src/schema/` (one file per owning slot, ADR-057) and `packages/db/migrations/0000_init.sql`; columns the API contract needs were added: `created_at` on asset, claim, allowed_mark, guideline, rule and rule_pack; `mime` on allowed_mark; `page_count` on guideline. Better Auth's `user`, `session`, `account` and `verification` are in `auth.ts`.

**What changed in v0.3:** columns found missing at the Stage 4 review: reused results, invitation email status and revocation, a `password_reset` table, guideline page texts, original file names; the approve trigger also checks manual-check ticks and open escalations; one version in flight per ADR-043.

**What changed in v0.2:** submission record and claim register; rule packs; runs with rounds and N/A; findings in their own table with one result per run; multi-role membership and org admin; release manifest; provider file handles; readable ids; usage counters and flags.

---

## 1. Principles

1. **The version is the unit of review.** A file is never overwritten; each upload is a row in `asset_version`.
2. **Facts are inserted, never updated:** results, findings, decisions, releases and history.
3. **The database enforces the critical rules too:** transitions, separation of duties, release gates that can be expressed in SQL, locked releases, append-only tables.
4. **Files live in the file store (Workers KV, ADR-064); the database keeps keys and hashes.**
5. **Every result is reproducible:** raw and final score, gates, findings, rule pack version, model id, prompt version, schema version.
6. **Readable ids for people** (`AS-101`, `APR-013`, `REL-021`, `CLM-014`, `RUN-0042`) next to UUIDs for machines.

## 2. Entity overview

```
user ─┬─< campaign_member (campaign, user, role) >─ campaign ─┬─< campaign_pack >─ rule_pack ─< pack_rule >─ rule >─ guideline
      │                                                       ├─< allowed_mark
      │                                                       └─< asset ─< asset_version ─┬─< claim
      │                                                                                  ├─< check_run ─< check_result ─< finding
      │                                                                                  ├─< decision
      │                                                                                  ├── release (0..1)
      │                                                                                  └─< provider_file
      ├─< notification · invitation
      └─< audit_event (append-only)
```

Better Auth owns `user`, `session`, `account`, `verification`. We add `org_role` (`member` / `org_admin`) and `display_name` to `user` through Better Auth's additional fields; there is no second user table.

## 3. Tables

Conventions: `uuid` primary keys (v7), `timestamptz` in UTC, enums as `text` with `CHECK`. ★ = immutable after insert. `display_id` = readable id from a per-type sequence.

### 3.1 Campaigns and people

| Table | Columns | Notes |
|---|---|---|
| `campaign` | `id`, `name`, `owner_id`, `market` (default `SG`), `review_deadline`, `ends_at`, `status` (`active`/`locked`/`archived`), `created_by`, `created_at` | `ends_at` blocks release after it (NF-OP-08); `review_deadline` orders the queue |
| `campaign_member` | `campaign_id`, `user_id`, `role` (`maker`/`checker`/`admin`), `granted_by`, `created_at` | PK `(campaign_id, user_id, role)`: **one person can hold several roles** (NF-OP-02) |
| `invitation` | `id`, `campaign_id`, `email`, `roles[]`, `token_hash`, `expires_at`, `accepted_at`, `revoked_at`, `email_status` (`pending`/`sent`/`failed`), `created_by`, `created_at` | Single use; token stored as a hash. A failed email leaves the invitation valid (FR-AUTH-02) |
| `password_reset` | `id`, `user_id`, `token_hash`, `expires_at` (24 h), `used_at`, `email_status` (`pending`/`sent`/`failed`), `issued_by`, `created_at` | Issued by an org admin (FR-AUTH-04, P-04); single use; using it ends every session of the user |
| `allowed_mark` | `id`, `campaign_id`, `label`, `owner_name`, `r2_key`★, `sha256`★, `original_name`★, `mime`★, `channels[]`, `valid_from`, `valid_until`, `permission_ref`, `added_by`, `created_at` | Allowed third-party marks for Check 01, with scope and expiry |

### 3.2 Guidelines, rules and packs

| Table | Columns | Notes |
|---|---|---|
| `guideline` | `id`, `code` (`NF-BG`), `title`, `version_label` (`v1.0`), `kind` (`brand`/`regulation`), `language`, `r2_key`★, `sha256`★, `original_name`★, `page_texts_r2_key`★ (JSON of the page texts extracted in the browser, FR-RULE-01), `page_count`★, `ingestion_status` (`pending`/`extracting`/`in_review`/`approved`/`failed`), `created_by`, `created_at` | NF-BG v1.0 and MAS FSG-03 are the first rows |
| `rule` | `id`, `guideline_id`, `code` (`NF-AD-03`, `FSG-03 §5.4`), `title`, `standard_text`, `how_to_check`, `test_case`, `page`, `check_type` (`logo`/`brand`/`mas`), `applies_to` (`asset`/`process`), `channels[]`, `intents[]`, `severity` (`blocking`/`major`/`minor`), `overridable` (bool), `needs_manual` (bool: pixel-precise and landing-page checks, ADR-040), `status` (`draft`/`approved`/`retired`), `approved_by`, `approved_at`, `created_at` | `standard_text` is what quotes are verified against; the org admin may correct it while `draft` (recorded), and a trigger freezes it once `approved` (FR-RULE-04). Nera pages carry *Quy chuẩn* (standard), *Cách kiểm* (how to check) and *Ca kiểm thử* (test case); all three are kept. `UNIQUE(guideline_id, code)` |
| `rule_pack` | `id`, `code` (`NF-PACK-SG-DIGITAL`), `version` (semver), `market`, `channels[]`, `valid_from`, `valid_until`, `status` (`draft`/`published`/`revoked`), `manifest` (jsonb), `published_by`, `published_at`, `revoked_reason`, `created_at` | `UNIQUE(code, version)`. Published packs are immutable; change = new version (NF-OP-11) |
| `pack_rule` | `pack_id`, `rule_id` | Only `approved` rules with `applies_to = 'asset'` are scored; process rules are listed for reference |
| `campaign_pack` | `campaign_id`, `channel`, `pack_id` | Which pack applies to which channel in a campaign |

### 3.3 Assets and versions

| Table | Columns | Notes |
|---|---|---|
| `asset` | `id`, `display_id` (`AS-101`), `campaign_id`, `name`, `created_by`, `version_counter`, `created_at` | `version_counter` allocates n+1 under a row lock |
| `asset_version` | `id`, `asset_id`, `version_no`, `status`, `r2_key`★, `sha256`★, `original_name`★, `mime`★, `size_bytes`★, `page_count`★, `prepared_by`★, `created_at`★, `channel`, `intent`, `market`, `caption`, `landing_url`, `submitted_at`, `escalated` (bool), `status_changed_at` | `UNIQUE(asset_id, version_no)`. Submission fields are editable only in `draft`; after submit only `status`, `escalated`, `status_changed_at` change |
| `claim` | `id`, `display_id` (`CLM-014`), `version_id`, `text`, `source_ref`, `source_r2_key`, `source_file_name`, `limits`, `valid_until`, `location`, `created_at` | The claim register (NF-AD-02); editable only in `draft` |

### 3.4 Scoring

| Table | Columns | Notes |
|---|---|---|
| `check_run` | `id`, `display_id` (`RUN-0042`), `version_id`, `check_type`, `round`, `status` (`pending`/`running`/`succeeded`/`failed`/`na`), `na_reason`, `pack_id`, `attempts`, `lease_until`, `error_code`, `error_message`, `created_at`, `settled_at` | `UNIQUE(version_id, check_type, round)`. Retry by a person = new round. **Rows are the job state** |
| `check_result` | `id`★, `run_id`★ (unique), `version_id`★, `check_type`★, `model_score`★, `final_score`★, `band`★ (`pass`/`review`/`fail`), `gates_applied`★ (text[]), `reason`★, `uncertainty`★, `model_id`★, `prompt_version`★, `schema_version`★, `raw_ref`★, `reused`★ (bool), `reused_from_result_id`★, `marks_relied_on`★ (uuid[] of `allowed_mark`, null on results written before v0.5), `created_at`★ | One result per succeeded run; insert-only. A reused result (FR-SCORE-12, P-20) copies the original's scores, findings and marks relied on, and points to it. `marks_relied_on` lists the allowed marks Check 01 matched (empty for Checks 02 and 03); release gate 6 re-checks their validity (FR-REL-02) |
| `finding` | `id`★, `result_id`★, `kind`★ (`violation`/`missing_evidence`/`manual_check`/`suspected_injection`/`unreadable`), `rule_id`★, `quote`★, `quote_verified`★, `evidence`★, `page`★, `region`★ (normalised box), `severity`★, `confidence`★ | Insert-only; a result can have many findings |
| `provider_file` | `version_id`, `provider`, `file_ref`, `uploaded_at`, `expires_at`, `deleted_at` | Gemini Files API handle, shared by the three checks (ADR-033) |

### 3.5 Decisions, release, history

| Table | Columns | Notes |
|---|---|---|
| `decision` | `id`★, `display_id`★ (`APR-013` for approvals, `DEC-…` for the others), `version_id`★, `kind`★ (`approve`/`reject`/`override`/`escalate`/`resolve_escalation`/`confirm_na`), `actor_role`★ (`checker`/`admin`), `check_type`★, `from_band`★, `to_band`★, `comment`★, `evidence_r2_key`★, `evidence_file_name`★, `detail`★ (jsonb: manual-check findings ticked at approval), `actor_id`★, `idempotency_key`★ (unique), `created_at`★ | Insert-only. Override needs comment and evidence; reject, escalate and resolve need a comment. An Admin's rejection of an approved version is `reject` with `actor_role = admin` (ADR-038). The escalation flag of a version = an `escalate` without a later `resolve_escalation` |
| `release` | `id`★, `display_id`★ (`REL-021`), `version_id`★ (unique), `approval_id`★, `pack_ids`★, `sha256`★, `released_by`★, `released_at`★, `manifest`★ (jsonb), `export_r2_key` | One release per version, ever |
| `notification` | `id`, `user_id`, `kind`, `payload`, `created_at`, `read_at`, `email_status` | Only `read_at` and `email_status` change |
| `audit_event` | `id` (bigserial), `event_id` (uuid), `at`, `actor_id`, `actor_roles[]`, `action`, `outcome` (`ok`/`denied`/`blocked`), `reason`, `campaign_id`, `asset_id`, `version_id`, `file_sha256`, `run_id`, `pack_ref`, `decision_id`, `release_id`, `detail` (jsonb), `request_id` | Append-only; written in the same transaction as the action. Denied and blocked attempts are recorded too (NF-OP-02, NF-OP-08, NF-OP-10) |

### 3.6 Operations

| Table | Columns | Notes |
|---|---|---|
| `ai_usage_day` | `day`, `provider`, `calls`, `input_tokens`, `output_tokens`, `failures` | Daily cap and pacing |
| `feature_flag` | `key`, `enabled`, `rules` (jsonb), `updated_by`, `updated_at` | OpenFeature provider |

## 4. Rules the database enforces

| Rule | Mechanism |
|---|---|
| Allowed transitions only | Trigger on `asset_version` checks `(old.status, new.status)` against `Architecture.md` §5, including "Retry only on the asset's latest version" |
| One version in flight per asset | Partial unique index on `asset_version(asset_id)` where `status in ('draft','scoring','in_review')`: at most one version being prepared or reviewed per asset. A version in `approved`, `scoring_failed`, `rejected`, `discarded` or `released` does not block a new one (ADR-043) |
| Submission record frozen after submit | Trigger rejects changes to submission fields and claims unless status is `draft` |
| Separation of duties | Trigger on `decision`: actor ≠ `prepared_by`. Trigger on `release`: releaser ≠ `prepared_by` and ≠ actor of the approval |
| Approve only without a standing FAIL | Trigger on `decision(kind='approve')`: for each check, the latest band after overrides is not `fail`; every `na` run has a `confirm_na` decision; every `manual_check` finding of the latest results is listed as ticked in the approval's `detail` (P-02); and the version is not `escalated` (P-03) |
| Release gates expressible in SQL | Trigger on `release`: version `approved`, version is the latest of its asset (highest number not `discarded`, ADR-043), campaign `active` and `now() <= ends_at`, packs not `revoked`. Hash and allowed-mark validity are checked in the transaction by the API |
| Locked after release | Trigger rejects updates to a `released` version and inserts of decisions or runs for it |
| Append-only | App role has `INSERT, SELECT` only on `check_result`, `finding`, `decision`, `release`, `audit_event`; triggers raise on `UPDATE`/`DELETE` as a second layer |
| Published packs immutable | Trigger rejects changes to `pack_rule` of a `published` pack; `status` may only go `published → revoked` |

Database roles: `app_rw` (the Worker) and `migrator` (CI only). The Worker never holds migrator credentials.

## 5. Indexes (starting set)

- `asset_version (asset_id, version_no desc)`; `(status, status_changed_at)`; `(prepared_by)`.
- `check_run (status, lease_until)`; `(version_id, check_type, round desc)`.
- `check_result (version_id, check_type)`; `finding (result_id)`, `(rule_id)`.
- `decision (version_id, created_at)`; `(kind, check_type, created_at)` for the override rate.
- `audit_event (campaign_id, at desc)`, `(version_id, at desc)`, `(actor_id, at desc)`, `(outcome)` where not `ok`.
- `rule (guideline_id, status, check_type)`; GIN on `channels`, `intents`.
- `campaign_member (user_id)`.

## 6. Views

- **Review queue:** versions `in_review` in campaigns where the user holds `checker`, excluding versions the user prepared; ordered by `review_deadline`, worst overall band, `status_changed_at`.
- **Escalations:** versions with `escalated = true` for campaign Admins.
- **Campaign progress:** counts by status of each asset's latest version.
- **Override rate:** overrides ÷ scored checks reviewed, by `check_type`, `prompt_version` and `pack` version.
- **Version history:** `audit_event` rows for a version, joined to decisions, results and release, in time order. This is the "complete and readable" screen; a row missing its `version_id` is a defect (NF-OP-10 test case).

## 7. Files in the file store

Since ADR-064 the store is Workers KV: each key below holds the bytes, and `~meta/<key>` holds size, content type and the SHA-256 declared at upload. Column names such as `r2_key` keep their names.

| Prefix | Content | Access |
|---|---|---|
| `assets/{campaign}/{asset}/{version}/{uuid}` | Uploaded files (stored with SHA-256 checksum) | Through the Worker after authorization; short-lived signed link |
| `claims/{version}/{uuid}` | Claim evidence | Same as the version |
| `evidence/{decision}/{uuid}` | Override evidence | Campaign members |
| `guidelines/{guideline}/{uuid}` | Guideline PDFs | Org admins, scoring and extraction jobs |
| `marks/{campaign}/{uuid}` | Allowed marks | Admins, scoring job |
| `exports/{release}/{uuid}` | Release export (file + manifest) | Admins; owner by link |
| `raw/{run}/{attempt}` | Raw model responses | History only; never shown in the UI |

Keys use random UUIDs; original file names are kept in columns. The bucket is not public.

## 8. Sizing (Neon Free, per project)

A demo of about 200 versions produces a few thousand rows of runs, results, findings and decisions and a few thousand history rows; raw responses and files are in R2. Size stays far below the limit. The binding limit is **compute hours**, which is why nothing queries the database on a short timer. One Neon project for `dev` (a branch per task, one reusable `ci` branch) and one for `prod`.

## 9. Migrations and seeds

- Drizzle Kit generates SQL; triggers and roles live in hand-written SQL migrations; **Squawk** lints all of them in CI. One migration PR merges at a time.
- Expand first, contract in a later release; destructive changes need PO/PM approval.
- Seeds (`fixtures/`): NF-BG v1.0 and FSG-03 guideline rows, an approved rule set and `NF-PACK-SG-DIGITAL@1.0.0` / `NF-PACK-SG-PRINT@1.0.0`, a demo campaign, demo users holding each role (including one person with two roles to test separation of duties).

## 10. Data protection

- Personal data limited to name and email. Prompts contain no user, campaign or claim-owner identifiers.
- Test data uses pseudonymous ids (NF-OP-10).
- **Retention (ADR-041):** everything is kept for the life of the project: superseded versions, raw responses, guideline files, history. Archiving hides a campaign. At the end, `scripts/cleanup` deletes all rows, empties the R2 buckets and deletes any provider files.
- Before each rehearsal and the final demo: `pg_dump` of prod stored outside Neon.

## 11. Open items

1. Retention: closed by ADR-041.
2. Hash-chaining `audit_event` for tamper evidence: cheap, complicates concurrent writes; not in the demo by default.
3. Final lists of channels and intents: fixed in `SRS.md`.
