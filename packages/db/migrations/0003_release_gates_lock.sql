-- Owner: M4 (Ownership.md §5). Release rules the database enforces (Data.md §4):
--   1. Release gates expressible in SQL (FR-REL-02): on INSERT into release, the version is approved
--      and is the latest of its asset (highest number not discarded, ADR-043), the campaign is active
--      and not past ends_at, no pack used is revoked, the approval is an approve decision of that
--      version, and the release hash is the version's recorded hash. The R2 checksum and allowed-mark
--      validity are checked by the API in the same transaction.
--   2. Locked after release (FR-REL-06): no update of a released version, no decision or run for it.
--      A second release is already refused by release_version_id_unique (AC-REL-02.2).
--   3. Admin reject (FR-REL-07, ADR-038): a reject on an approved version is by a campaign Admin who
--      did not prepare it, with a reason of at least 10 characters.
-- Separation of duties on release (releaser ≠ preparer, ≠ approver) is M5's trigger (Ownership.md §5).
-- Errors start with the API error code (SRS.md §1.5) so a log line says which rule refused the row.

-- CREATE TRIGGER takes a SHARE ROW EXCLUSIVE lock: give up rather than queue behind live traffic.
SET lock_timeout = '5s';
--> statement-breakpoint
SET statement_timeout = '30s';
--> statement-breakpoint

CREATE OR REPLACE FUNCTION release_gates_ck() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v record;
  latest_no integer;
  revoked_ref text;
BEGIN
  -- Lock the version and its asset: no concurrent upload, discard or status change while the gates are read.
  SELECT av.status, av.version_no, av.asset_id, av.sha256, c.status AS campaign_status, c.ends_at
    INTO v
    FROM asset_version av
    JOIN asset a ON a.id = av.asset_id
    JOIN campaign c ON c.id = a.campaign_id
   WHERE av.id = NEW.version_id
     FOR UPDATE OF av, a;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: version % does not exist', NEW.version_id USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v.status <> 'approved' THEN
    RAISE EXCEPTION 'GATE_BLOCKED: gate 1, version % is %, not approved', NEW.version_id, v.status USING ERRCODE = 'check_violation';
  END IF;

  SELECT max(version_no) INTO latest_no FROM asset_version WHERE asset_id = v.asset_id AND status <> 'discarded';
  IF v.version_no <> latest_no THEN
    RAISE EXCEPTION 'GATE_BLOCKED: gate 2, v% exists; only the latest version can be released', latest_no USING ERRCODE = 'check_violation';
  END IF;

  IF v.campaign_status <> 'active' OR now() > v.ends_at THEN
    RAISE EXCEPTION 'GATE_BLOCKED: gate 4, campaign is % and ends at %', v.campaign_status, v.ends_at USING ERRCODE = 'check_violation';
  END IF;

  SELECT code || '@' || version INTO revoked_ref
    FROM rule_pack
   WHERE id = ANY (NEW.pack_ids) AND status = 'revoked'
   LIMIT 1;
  IF revoked_ref IS NOT NULL THEN
    RAISE EXCEPTION 'GATE_BLOCKED: gate 5, rule pack % is revoked', revoked_ref USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM decision d WHERE d.id = NEW.approval_id AND d.version_id = NEW.version_id AND d.kind = 'approve') THEN
    RAISE EXCEPTION 'GATE_BLOCKED: approval % is not an approval of version %', NEW.approval_id, NEW.version_id USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.sha256 <> v.sha256 THEN
    RAISE EXCEPTION 'GATE_BLOCKED: release hash differs from the hash recorded at upload' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER release_gates_ck
  BEFORE INSERT ON release
  FOR EACH ROW EXECUTE FUNCTION release_gates_ck();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION release_lock_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'INVALID_TRANSITION: version % is released and locked', OLD.id USING ERRCODE = 'check_violation';
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER release_lock_version
  BEFORE UPDATE ON asset_version
  FOR EACH ROW WHEN (OLD.status = 'released')
  EXECUTE FUNCTION release_lock_version();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION release_lock_children() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM asset_version WHERE id = NEW.version_id AND status = 'released') THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: version % is released; no % may be added', NEW.version_id, TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER release_lock_decision
  BEFORE INSERT ON decision
  FOR EACH ROW EXECUTE FUNCTION release_lock_children();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER release_lock_check_run
  BEFORE INSERT ON check_run
  FOR EACH ROW EXECUTE FUNCTION release_lock_children();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION release_admin_reject_ck() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v record;
BEGIN
  SELECT av.status, av.prepared_by, a.campaign_id
    INTO v
    FROM asset_version av
    JOIN asset a ON a.id = av.asset_id
   WHERE av.id = NEW.version_id;
  IF NOT FOUND OR v.status <> 'approved' THEN
    RETURN NEW; -- a Checker's reject during review is M3's rule
  END IF;
  IF NEW.actor_role <> 'admin' THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: an approved version is rejected by an Admin only' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.actor_id = v.prepared_by THEN
    RAISE EXCEPTION 'SEPARATION_OF_DUTIES: the preparer cannot reject their own approved version' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM campaign_member m WHERE m.campaign_id = v.campaign_id AND m.user_id = NEW.actor_id AND m.role = 'admin') THEN
    RAISE EXCEPTION 'FORBIDDEN: only a campaign Admin can reject an approved version' USING ERRCODE = 'check_violation';
  END IF;
  IF length(btrim(coalesce(NEW.comment, ''))) < 10 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: the reason needs at least 10 characters' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER release_admin_reject_ck
  BEFORE INSERT ON decision
  FOR EACH ROW WHEN (NEW.kind = 'reject')
  EXECUTE FUNCTION release_admin_reject_ck();
