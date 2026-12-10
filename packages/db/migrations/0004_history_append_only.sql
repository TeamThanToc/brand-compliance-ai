-- Owner: M4 (history, Ownership.md §3). audit_event is append-only (FR-HIST-01, AC-HIST-01.2; Data.md §4;
-- Cybersecurity.md T3). This is the trigger layer: UPDATE and DELETE raise for every role, the app
-- role included. The grant layer (app_rw holds only INSERT, SELECT) comes with the roles migration
-- (leader, Ownership.md §5). TRUNCATE fires no row trigger, so the end-of-project cleanup (Data.md §10,
-- ADR-041) still works for the migrator role.

-- CREATE TRIGGER takes a SHARE ROW EXCLUSIVE lock: give up rather than queue behind live traffic.
SET lock_timeout = '5s';
--> statement-breakpoint
SET statement_timeout = '30s';
--> statement-breakpoint

CREATE OR REPLACE FUNCTION audit_event_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FORBIDDEN: audit_event is append-only; % is refused', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER audit_event_append_only
  BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION audit_event_append_only();
