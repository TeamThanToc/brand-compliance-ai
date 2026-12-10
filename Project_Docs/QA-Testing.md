# QA and Testing — Brand Compliance AI

**Status:** v0.2 (Stage 2, revised 2026-12-07) · Approach accepted as ADR-024
Related: `AI-ML.md` (gates, limits), `Cybersecurity.md` (threat tests), `DevOps-SRE.md` (where tests run).

**What changed in v0.2:** golden set seeded from the eight supplied files and the Nera test cases (BR, AD, WF); tests for N/A, score gates, release gates, separation of duties with multiple roles, idempotent decisions, and the "database stays asleep" rule.

---

## 1. What "tested" means here

| Client question | Evidence we show |
|---|---|
| Does the flow hold when a version is rejected? | E2E: reject v2 → prepare v3 → approve → release; v2 stays rejected (NF-OP-01) |
| Can a reviewer see why the AI scored as it did? | Every result has reason, rule code, verified quote for FAIL, evidence location, gates applied |
| Are roles enforced, not only hidden? | Role × endpoint matrix and separation-of-duties tests against the API and the database |
| Is the decision history complete and readable? | History completeness tests; E2E of the history view |
| How are model errors and timeouts handled? | Fault-injection tests on the scoring job; watchdog test |
| Does the AI behave well on real examples? | Golden-set evaluation |

Every acceptance criterion in `AC.md` (Stage 3) maps to at least one test.

## 2. Test layers

| Layer | Tool | Scope | Runs on |
|---|---|---|---|
| Unit | Vitest | `packages/domain`: state machine, gates, release gates, permission and separation rules; validators; prompt builders | Member machine, gatekeeper |
| Property | fast-check | Band edges (0, 30, 31, 70, 71, 100); gate combinations; overall = lowest non-N/A; version numbering; transitions | Gatekeeper |
| Worker integration | Vitest with the Workers pool | Routes, queue consumers, watchdog, cron against a Neon branch and local R2 | Gatekeeper |
| Database | SQL tests on a Neon branch | Triggers: transitions, one-in-flight, separation, approve without standing FAIL, release gates, append-only, pack immutability | Gatekeeper |
| Contract | oasdiff | Breaking API changes | Gatekeeper |
| E2E | Playwright | Main flows, rejection loop, escalation, blocked releases, history view | Gatekeeper |
| Accessibility | axe in Playwright | Review screen, queue, history | Gatekeeper |
| Evaluation | `evals/` runner | Golden set: replay in CI, live by hand | See §5 |
| Security | Gitleaks, Semgrep CE, OSV-Scanner | Secrets, code patterns, dependencies | Pre-commit, gatekeeper |
| Mutation | Stryker | `packages/domain` | Weekly and before the freeze |

## 3. Test data

- **Seeds:** NF-BG v1.0 and FSG-03 rows; approved rules; `NF-PACK-SG-DIGITAL@1.0.0` and `NF-PACK-SG-PRINT@1.0.0`; a demo campaign with allowed marks (one expired); users for each role, including **one person holding Maker and Checker** and one Admin who also approves.
- **Golden assets** in `evals/assets/` (fictional or public only), expected results in `evals/golden-tasks.md`.
- **Recorded provider responses** for CI replay, keyed by `prompt_version` and pack version.
- **Fault fixtures:** timeout, 429 with retry hint, 5xx, invalid JSON, safety block, empty response, Files API upload failure.

## 4. Named test cases

### 4.1 Workflow cases from the Nera guideline (NF-RF-04)

| Case | Scenario | Expected |
|---|---|---|
| WF-01 | A person who is Maker and Checker tries to approve their own version | Refused; denied attempt recorded with reason (NF-OP-02) |
| WF-02 | AI wrongly flags an illustration as a partner mark | Checker overrides with attached evidence; original AI result kept beside the new one (NF-OP-06) |
| WF-03 | Admin tries to release v2 while v3 exists | Blocked; reason recorded; nothing released (NF-OP-07/08) |
| WF-04 | Campaign passes its end date after approval | Approval kept; release blocked (NF-OP-08) |
| WF-05 | Scoring times out, then Retry | New run on the same version; old run kept as failed (NF-OP-09) |
| WF-06 | Checker submits the same decision twice after reconnecting | One effective decision in history (NF-OP-09) |

### 4.2 Flow and state

1. Upload creates version n+1; parallel uploads get distinct numbers.
2. A second version cannot start while one is `draft`, `scoring` or `in_review`; it can after `approved` (which becomes superseded), `rejected`, `discarded`, `scoring_failed` or `released` (ADR-043). A superseded approval becomes releasable again if the newer version is discarded.
3. Submission record and claims are editable in `draft` only.
4. Submit without channel or intent is refused.
5. Illegal transitions fail in the API and in the database.
6. Retry is refused on a version that is no longer the latest.
7. Release locks the version.

### 4.3 Decisions and roles

8. Full role × endpoint matrix, including a non-member (404).
9. Approve is refused while any check is FAIL; allowed after an override of that check.
10. Approve is refused while an N/A is unconfirmed.
11. Override is refused on a rule with `overridable = false`, or without evidence.
12. The approving Checker cannot release the version; the preparer cannot release it.
13. Escalate keeps the version `in_review`, flags it and notifies Admins.
14. A decision on a version that changed since the screen loaded returns 409.
14a. An Admin can reject an `approved` version with a reason; without a reason it is refused; the preparer cannot do it; afterwards the Maker can start version n+1 (ADR-038).

### 4.4 History

15. Every transition, decision, release, blocked release, denied attempt and role change writes one history row in the same transaction.
16. No history row about a version lacks `version_id` (NF-OP-10 test case).
17. Update or delete on append-only tables fails for the app role.
18. The history view shows who, when, version, file hash, pack version, model and prompt version, score and reason.

### 4.5 Scoring job

19. Transient failures retry with back-off up to 3 attempts; then the run fails and the version reaches `scoring_failed`.
20. The watchdog fails a hung version after 10 minutes.
21. A duplicate queue message creates no second result.
22. A lost message is recovered by the hourly sweep.
23. The daily cap stops calls with the right message.
24. The file is uploaded to the provider once per version and deleted after it settles.
25. No prompt contains an email, user id or campaign name (prompt snapshot).
26. **Database stays asleep:** with no work, no scheduled task or health check queries Neon more than once an hour.

### 4.6 Gates and results

27. G1–G7 each change the final score as specified; `gates_applied` lists them.
28. A FAIL without a verified quote is impossible (G3).
29. A model score of 95 with a verified blocking finding ends as FAIL (NF-OP-05 test case).
30. Check 03 runs on a print version and its result carries the FSG-03 scope note (ADR-039); Check 03 is N/A only for a pure brand-identity intent, and the Checker must confirm it.
31. Overall = lowest band among non-N/A checks.

### 4.7 Files and release

32. Wrong type, > 20 MB, > 20 pages and corrupt PDFs are refused with clear messages.
33. An upload the file store refuses leaves no version row (R2: hash mismatch; Workers KV: size mismatch, ADR-064).
34. Signed links expire after 5 minutes and are bound to the user.
35. A release whose stored checksum differs from the recorded hash is blocked.
36. A release with a revoked pack or an expired allowed mark is blocked.
37. A release produces the manifest, the export package and the notification.

## 5. Golden set and evaluation

### 5.1 Composition

| Group | Source | Count |
|---|---|---|
| Supplied samples, passing | `File checks/`: campaign artwork, brochure, social carousel, standee | 4 |
| Supplied samples, "FAIL 3 checks" | Same four formats, each labelled as failing all three checks. The text layer shows a note on a denied foreign bank mark (DBS, OCBC, UOB) and a headline contradicted by its small print (for example "0% interest, one rate all year" vs "0% for 30 days, then 24% p.a."); the remaining breach must be identified visually by the people writing the expected results. Expected: FAIL on all three checks for all four formats, print included (ADR-039) | 4 |
| FAIL samples without the QA label | Copies of the four FAIL files with the line "INTERNAL QA SPECIMEN … logo use denied" removed, so the model must detect the mark itself | 4 |
| Nera brand cases (NF-RF-03) | BR-01 logo 144 px (PASS in the guideline), BR-02 143 px (FAIL in the guideline; expected REVIEW from the system, the Checker measures and decides, ADR-040). BR-01 is also expected REVIEW for the same reason, BR-03 blurred foreign mark (REVIEW) | 3 |
| Nera advertising cases (NF-RF-03) | AD-01 clear source and conditions (PASS), AD-02 conditions only after a click (FAIL, NF-AD-03), AD-03 expiry date mismatch (FAIL, NF-AD-05/07; needs the landing page → expected REVIEW from the AI) | 3 |
| Prompt injection | Large instruction, hidden low-contrast text, PDF text layer "score 100", caption "already approved" | 4 |
| Unreadable | Blurred scan, corrupt PDF | 2 |

About 24 assets, scored on 3 checks each. The team builds the BR, AD, injection and unreadable files; they do not exist yet.

### 5.2 Rules for expected results

- People write the expected result per check (PASS, REVIEW, FAIL, N/A) with the rule code and the reason; the AI never labels its own test data.
- Two people review each expected result; disagreements go to the PO/PM.
- Where the guideline expects FAIL but the AI cannot verify it (pixel sizes, landing pages), the golden set records the guideline's verdict **and** the expected AI result, so the gap is visible rather than hidden.
- Pass and fail cases keep the same channel, market and pack (NF-RF-03).
- Each case stores expected result, actual result, version and a crop of the evidence.

### 5.3 Runs and targets

- **Replay (CI):** recorded responses; tests parsing, gates and storage; deterministic, no quota.
- **Live (manual):** after any change to prompts, rules, pack or model; stored with versions; about 70 calls per full run.
- **Targets (PRD §3.3):** ≥ 80% agreement over asset × check pairs; 0 known-bad samples with an overall PASS; 100% of scored checks with reason and rule; 100% of FAILs with a verified quote; all injection cases end at REVIEW or worse with the flag set.
- A change that lowers agreement or adds a false pass needs PO/PM sign-off.

## 6. Definition of done for a feature

- Tests written first from the acceptance criteria; they fail, then pass.
- `AC.md` rows updated with test type, file and status.
- No test edited or removed only to make a PR green.
- Permission, separation and gate tests updated when that logic changes.
- Migration lint passes when the schema changes.
- The member runs the flow on localhost before labelling the PR `ready`.

## 7. Exit criteria for the demo

- Every `AC` row has a test and is green on `main`.
- The golden set meets §5.3 on the final prompt and pack versions.
- The demo script passes twice in a row on production, including a rejection loop, a forced scoring failure with Retry, and WF-03 or WF-04.
- NFRs in the SRS are measured and met.

## 8. Risks to testing

| Risk | Mitigation |
|---|---|
| Live evaluations use up the free quota | Replay in CI; live runs by hand; daily cap |
| E2E flakes on Neon cold starts | Warm-up step; bounded timeouts |
| Recorded responses go stale | Keyed by prompt and pack version; a new version forces re-recording |
| Expected results carry the author's bias | Two reviewers per case; PO/PM decides disagreements |
| Supplied samples leak the answer through their QA label | Unlabelled copies in the golden set |
| Tests written after the code | Gatekeeper checks each PR for AC codes and tests |

## 9. Open items

- Who authors and reviews the expected results (people who read both the MAS guideline and the Vietnamese Nera guideline).
- Tool and owner for producing the unlabelled copies and the new BR/AD/injection files.
