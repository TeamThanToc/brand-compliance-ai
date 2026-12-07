# Fixtures — Mock Data, Schemas & Validator (Stage 4)

**Status:** v0.2 (Stage 5, 2026-12-07) · **Purpose:** Coherent camelCase JSON API fixtures, the `DataAccessClient` interface (`UX-UI.md` §6.6) and an invariant validator. **Since Stage 5 the schemas live in `packages/contracts/`** (the API contract); fixtures are validated against them. Fixture-only fields (such as `filePlaceholderUrl`) and fixture-only rules (`@example.com` emails) stay here.

---

## 1. How to Validate

From the repository root (on PowerShell 5.1 call `pnpm.cmd` if `.ps1` scripts are blocked; run each command on its own line):

```powershell
pnpm.cmd install
```

```powershell
pnpm.cmd fixtures:validate
```

---

## 2. Layout

- Schemas: imported from `@bcai/contracts` (`packages/contracts/src/schemas/`).
- `data/*.json` — 21 normalized JSON data files forming one consistent fictional world (`Nera Q1 Launch`, `Nera SG Print Refresh`, `Nera Year-End 2025`, `@example.com` emails, Nera NF-BG v1.0 Vietnamese rules + MAS FSG-03 passages, `File checks/` asset names).
- `data-access.ts` — Pure TypeScript `DataAccessClient` interface consumed by React pages (`UX-UI.md` §6.6).
- `validate.ts` — Enforces schema parsing, foreign-key integrity, score/band ranges, verified quote matching, overall effective band calculation, separation of duties, approval guards, one-in-flight / consecutive versioning, release hash/latest checks, `@example.com` emails, and coverage assertions.

---

## 3. Scenario & Coverage Index

| Scenario / Requirement (`Stage4_Prompt.md` §7) | Record IDs & Fixture Files |
|---|---|
| **UC-01** Create asset, data notice, draft, claims, discard, submit | `ast_109`, `ver_as109_v1` (`discarded`), `ver_as109_v2` (`draft`), `clm_014` (`claims.json`) |
| **UC-02** Scoring in progress (mixed states) & results with gates/quotes | `ver_as107_v1` (`run_107_1_1` succeeded, `run_107_1_2` running, `run_107_1_3` pending); `ver_as101_v1`, `ver_as102_v2` |
| **UC-03** Scoring fails then Retry (Round 1 fail → Round 2 pass) | `ver_as105_v1` (`run_105_1_2` timeout → `run_105_2_2` succeeded; `evt_005`, `evt_006`); `ver_as108_v1` (`blocked` & `quota_reached`) |
| **UC-04** Checker overrides with evidence & ticks manual check to approve | `ver_as103_v1` (`dec_003` override with `nera-illustration-source.png`); `ver_as119_v1` (`apr_006` ticking `fnd_119_1_1`) |
| **UC-05** Rejection loop & comparison | `ast_102` (`ver_as102_v1` rejected `dec_002` → `ver_as102_v2` in_review); `ast_101` (`v1` → `v2` → `v3`) |
| **UC-06** Escalation open & resolved | Open: `ver_as105_v1` (`dec_004`); Resolved: `ver_as106_v1` (`dec_005` → `dec_006`) |
| **UC-07** Successful release with manifest & 3-file export | `ver_as101_v3` → `rel_001` (`REL-001`, `releases.json`, `evt_016`) |
| **UC-08** Release blocked on all 7 gates (incl. Superseded WF-03 & Expired WF-04) | Gate 1: `evt_017`; Gate 2 Superseded: `ver_as101_v2` (`evt_014`); Gate 3: `evt_018`; Gate 4: `ver_as120_v1` (`evt_019`); Gate 5: `ver_as116_v2` (`evt_020`); Gate 6: `ver_as117_v1` (`evt_021`); Gate 7: `evt_022` |
| **UC-09** Admin rejects an approved version | `ver_as106_v1` (`apr_003` → Admin reject `dec_007`, `evt_008`) |
| **UC-10** Guideline upload, rule review (mismatch flag) & rule packs | `gdl_nf_bg`, `gdl_fsg03`, `gdl_wealth_supp`, `rul_sg_wlt_01` (`textMismatchFlag: true`), `pck_dig_100`, `pck_prt_101`, `pck_dig_101` |
| **UC-11** Campaigns (`active`/`locked`/`archived`), invitations (email failed copy link), password resets | `cmp_q1`, `cmp_q2`, `cmp_2025`; `inv_pending_01` (`emailStatus: "failed"`), `inv_expired_01`; `rst_valid_01`, `rst_expired_01` |
| **UC-12** Denied self-approval WF-01 (Maker+Checker Dung) | `ver_as104_v1` (`preparedBy: "usr_dung"`, denied attempt `evt_004`) |
| **UC-13** Complete version history & campaign activity (denied visibility) | `audit-events.json` (`evt_001` … `evt_035`, SGT timestamps, readable IDs) |
| **UC-14** Daily AI quota reached | `ai-usage.json` (`2026-12-07`: `150/150`, `quotaReached: true`), `run_108_1_2` (`quota_reached`) |
| **UC-15** Revoked rule pack & remapping | `pck_prt_100` (`revoked`), `ver_as116_v2` blocked on Gate 5 (`evt_020`) |
| **UC-16** Override-rate analytics (Check 01 / p2 = 30% = 3/10) | `dec_003` (`ver_as103_v1`), `dec_009` (`ver_as110_v1`), `dec_010` (`ver_as111_v1`) across 10 reviewed Check 01 versions |
| **Score gates G1–G7** | G1: `res_101_1_1`, `res_103_1_1`; G2: `res_105_2_2`; G3: `res_104_1_2`; G4: `res_102_2_2`; G5: `res_102_2_1`, `res_114_1_2`, `res_119_1_1`; G6: `res_113_1_1`, `res_118_1_1`; G7: `res_105_1_3` |
| **Reused result (P-20)** | `res_106_2_1` (`reused: true`, `reusedFromResultId: "res_115_1_1"`) |
| **N/A confirmed & unconfirmed** | Confirmed: `ver_as115_v1` (`dec_008`); Unconfirmed: `ver_as104_v1` (`run_104_1_3`) |
| **Expired allowed mark** | `mrk_sgfindex` (`validUntil: "2026-11-15T15:59:59Z"`, `allowed-marks.json`) |
| **All 8 notification events** | `ntf_001` … `ntf_008` (`notifications.json`) |
