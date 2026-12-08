SET LOCAL lock_timeout = '1s';
--> statement-breakpoint
SET LOCAL statement_timeout = '5s';
--> statement-breakpoint
CREATE FUNCTION enforce_review_approval() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  reviewed_version record;
  latest record;
  ticked jsonb;
  effective_band text;
BEGIN
  SELECT status, prepared_by, escalated
    INTO reviewed_version
    FROM asset_version
    WHERE id = NEW.version_id
    FOR UPDATE;

  IF NOT FOUND OR reviewed_version.status <> 'in_review' THEN
    RAISE EXCEPTION 'Approval requires a version in review' USING ERRCODE = '23514';
  END IF;
  IF reviewed_version.prepared_by = NEW.actor_id THEN
    RAISE EXCEPTION 'The preparer cannot approve this version' USING ERRCODE = '23514';
  END IF;
  IF reviewed_version.escalated THEN
    RAISE EXCEPTION 'Resolve the escalation before approving' USING ERRCODE = '23514';
  END IF;

  ticked := COALESCE(NEW.detail -> 'tickedManualFindingIds', '[]'::jsonb);
  IF jsonb_typeof(ticked) <> 'array' THEN
    RAISE EXCEPTION 'Approval requires an array of manual findings' USING ERRCODE = '23514';
  END IF;

  FOR latest IN
    SELECT check_kind.kind, run.status, result.id AS result_id, result.band, result.created_at
    FROM (VALUES ('logo'), ('brand'), ('mas')) AS check_kind(kind)
    LEFT JOIN LATERAL (
      SELECT id, status
      FROM check_run
      WHERE version_id = NEW.version_id AND check_type = check_kind.kind
      ORDER BY round DESC
      LIMIT 1
    ) AS run ON true
    LEFT JOIN check_result AS result ON result.run_id = run.id
  LOOP
    IF latest.status = 'na' THEN
      IF NOT EXISTS (
        SELECT 1 FROM decision
        WHERE version_id = NEW.version_id AND kind = 'confirm_na' AND check_type = latest.kind
      ) THEN
        RAISE EXCEPTION 'Confirm N/A for check % before approving', latest.kind USING ERRCODE = '23514';
      END IF;
      CONTINUE;
    END IF;

    IF latest.status IS DISTINCT FROM 'succeeded' OR latest.result_id IS NULL THEN
      RAISE EXCEPTION 'Scoring for check % is incomplete', latest.kind USING ERRCODE = '23514';
    END IF;

    SELECT to_band INTO effective_band
      FROM decision
      WHERE version_id = NEW.version_id AND kind = 'override' AND check_type = latest.kind
        AND created_at >= latest.created_at
      ORDER BY created_at DESC, id DESC
      LIMIT 1;

    IF COALESCE(effective_band, latest.band) = 'fail' THEN
      RAISE EXCEPTION 'A FAIL still stands for check %', latest.kind USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
      SELECT 1 FROM finding
      WHERE result_id = latest.result_id AND kind = 'manual_check' AND NOT (ticked ? id::text)
    ) THEN
      RAISE EXCEPTION 'Manual checks for % must be ticked', latest.kind USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER review_approval_guard
BEFORE INSERT ON decision
FOR EACH ROW WHEN (NEW.kind = 'approve')
EXECUTE FUNCTION enforce_review_approval();
