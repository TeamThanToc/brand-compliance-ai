-- Owner: Leader (Ownership.md §5). Database roles and grants (Data.md §4, DevOps-SRE.md §2).
-- app_rw is the Worker's role. It is created NOLOGIN; whoever holds the Neon console gives it a
-- password with ALTER ROLE app_rw WITH LOGIN PASSWORD '…' (never in a migration or a file).
-- The role running migrations (migrator, CI only) owns the tables; app_rw never does.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    CREATE ROLE app_rw NOLOGIN;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_rw;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_rw;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_rw;
--> statement-breakpoint
-- Append-only: insert and read, never change or remove (Data.md §4; triggers are the second layer).
REVOKE UPDATE, DELETE, TRUNCATE ON "check_result", "finding", "decision", "release", "audit_event" FROM app_rw;
--> statement-breakpoint
-- Tables and sequences later migrations create get the same default grants. A later append-only
-- table must revoke UPDATE and DELETE in its own migration.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_rw;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_rw;
