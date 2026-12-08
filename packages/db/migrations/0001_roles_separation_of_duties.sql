CREATE FUNCTION enforce_decision_separation_of_duties()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM asset_version
    WHERE id = NEW.version_id AND prepared_by = NEW.actor_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'check_violation',
      CONSTRAINT = 'decision_separation_of_duties',
      MESSAGE = 'You prepared this version.';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER decision_separation_of_duties
BEFORE INSERT ON decision
FOR EACH ROW EXECUTE FUNCTION enforce_decision_separation_of_duties();
--> statement-breakpoint
CREATE FUNCTION enforce_release_separation_of_duties()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  approver uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM asset_version
    WHERE id = NEW.version_id AND prepared_by = NEW.released_by
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'check_violation',
      CONSTRAINT = 'release_separation_of_duties',
      MESSAGE = 'You prepared this version.';
  END IF;

  SELECT actor_id INTO approver FROM decision
  WHERE id = NEW.approval_id AND version_id = NEW.version_id AND kind = 'approve';

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'check_violation',
      CONSTRAINT = 'release_approval_matches_version',
      MESSAGE = 'The approval must belong to this version.';
  END IF;

  IF approver = NEW.released_by THEN
    RAISE EXCEPTION USING
      ERRCODE = 'check_violation',
      CONSTRAINT = 'release_separation_of_duties',
      MESSAGE = 'You approved this version.';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER release_separation_of_duties
BEFORE INSERT ON release
FOR EACH ROW EXECUTE FUNCTION enforce_release_separation_of_duties();
