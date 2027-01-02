# Module 5 — Campaign management

**Codes:** FR-CAMP-01 … 06 · **Status:** v0.2 (Stage 4, 2026-12-07) · **Source:** PRD §6 Module 5 · ADR-010, 028, 031, 032
Related: `Data.md` §3.1–3.3, `UseCase.md` UC-10, UC-11.

---

## FR-CAMP-01 Create a campaign

**Description:** An org admin creates a campaign and names its owner.

**Details**
- Fields: name (required, unique among active campaigns), owner (a user who becomes the campaign's Admin), market (default `SG`), review deadline (optional date), end date (required; release is blocked after it, evaluated in Singapore time).
- The campaign starts `active` with no packs mapped; Submit is refused until a pack is mapped for the channel (FR-CAMP-03).

**Acceptance criteria**
- **AC-CAMP-01.1** · integration — Given an org admin, when they create "Q1 Cashback" with an owner and an end date, then the campaign is `active` and the owner holds the Admin role in it.
- **AC-CAMP-01.2** · integration — Given a user without the org-admin role, when they create a campaign, then the API answers `FORBIDDEN`.

**Links:** UC-11 · Slice 6 · Data: `campaign` · ADR-031 · Screen: SCR-04

## FR-CAMP-02 Edit campaign settings and status

**Description:** A campaign Admin or an org admin changes the campaign's settings and status.

**Details**
- Editable: name, review deadline, end date, owner (to another campaign Admin).
- Status: `active` → `locked` (a pause: no new versions, submissions or releases, since release gate 4 requires `active` (ADR-032); reviews continue) → `archived` (hidden from lists; read-only). `locked` → `active` is allowed; `archived` is final (`SRS.md` P-17).
- Every change is recorded with old and new values. Moving the end date never changes past releases.

**Acceptance criteria**
- **AC-CAMP-02.1** · integration — Given a `locked` campaign, when a Maker uploads or submits, then it is refused with `CAMPAIGN_INACTIVE`, a release attempt is blocked on gate 4, and a Checker can still decide.
- **AC-CAMP-02.2** · integration — Given an end-date change, when it is saved, then a history row holds the old and new dates.

**Links:** UC-11 · Slice 6 · Data: `campaign` · Screen: SCR-06

## FR-CAMP-03 Map rule packs to channels

**Description:** For each channel used in the campaign, an Admin chooses which published rule pack applies (ADR-028).

**Details**
- Only `published` packs whose market matches the campaign's and whose channels include the chosen channel can be mapped.
- Defaults offered for Nera: `social`, `web`, `email` → `NF-PACK-SG-DIGITAL@1.0.0`; `print`, `event` → `NF-PACK-SG-PRINT@1.0.0`.
- Changing a mapping affects only versions submitted afterwards; scored versions keep the pack they used.

**Acceptance criteria**
- **AC-CAMP-03.1** · integration — Given a revoked or draft pack, when an Admin maps it, then it is refused with `VALIDATION_FAILED`.
- **AC-CAMP-03.2** · integration — Given v1 scored with pack 1.0.0 and the mapping changed to 1.1.0, when v1 is viewed, then it still shows 1.0.0, and v2 submitted afterwards uses 1.1.0.

**Links:** UC-10 · Slice 6 · Data: `campaign_pack` · Screen: SCR-06

## FR-CAMP-04 Manage allowed marks

**Description:** An Admin keeps the campaign's list of third-party marks that may appear, with scope and expiry (ADR-010).

**Details**
- Each mark: label, owner name, reference image (PNG or JPG ≤ 5 MB; SVG refused), channels, valid from, valid until, permission reference (required).
- Marks are never deleted; an Admin can end a mark's validity early. History records every change.
- Check 01 receives only marks valid for the version's channel on the scoring date; release gate 6 re-checks validity on the release date.

**Acceptance criteria**
- **AC-CAMP-04.1** · integration — Given a mark valid until yesterday, when a version is scored, then that mark is not sent to Check 01.
- **AC-CAMP-04.2** · integration — Given a mark without a permission reference, or an SVG image, when it is saved, then it is refused with `VALIDATION_FAILED`.
- **AC-CAMP-04.3** · e2e — Given the Add mark dialog, when a file that is not a PNG or JPG is chosen, then the field says so and the mark cannot be saved; and when a mark was saved, then the dialog opens empty for the next one.

**Links:** UC-10 · Slice 6 · Data: `allowed_mark` · ADR-010, 032 · Screen: SCR-06

## FR-CAMP-05 Campaign overview

**Description:** Members see every asset of the campaign with its latest version and progress at a glance.

**Details**
- Per asset: id and name, latest version number and status, overall result, preparer, last change.
- Counts of latest versions by stage: preparing (`draft`), scoring (`scoring`, `scoring_failed`), in review, approved, released, rejected or discarded.
- Filters: status, channel, overall result.

**Acceptance criteria**
- **AC-CAMP-05.1** · integration — Given assets whose latest versions are draft, in review, approved and released, when the overview loads, then the counts are one per stage and each asset row shows its latest version only.

**Links:** UC-11 · Slice 6 · Data: campaign progress view · Screen: SCR-04, SCR-05

## FR-CAMP-06 Create an asset

**Description:** A Maker creates an asset in a campaign before uploading its first version.

**Details**
- Fields: name (required). The asset gets a readable id `AS-…`. The campaign must be `active`.

**Acceptance criteria**
- **AC-CAMP-06.1** · integration — Given an active campaign, when a Maker creates "Standee Orchard Road", then an asset `AS-…` exists with no versions and the Maker can upload v1.

**Links:** UC-01 · Slice 1 · Data: `asset` · Screen: SCR-05
