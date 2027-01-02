-- Apply the migrations to a disposable database before executing this file.
BEGIN;

DO $$
<<test>>
DECLARE
  maker_id uuid := gen_random_uuid();
  checker_id uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  campaign_id uuid := gen_random_uuid();
  asset_id uuid := gen_random_uuid();
  other_asset_id uuid := gen_random_uuid();
  version_id uuid := gen_random_uuid();
  other_version_id uuid := gen_random_uuid();
  approval_id uuid := gen_random_uuid();
  other_approval_id uuid := gen_random_uuid();
  failed_constraint text;
  failed_message text;
BEGIN
  INSERT INTO "user" (id, name, display_name, email) VALUES
    (maker_id, 'Maker', 'Maker', 'role-maker@example.com'),
    (checker_id, 'Checker', 'Checker', 'role-checker@example.com'),
    (admin_id, 'Admin', 'Admin', 'role-admin@example.com');
  INSERT INTO campaign (id, name, owner_id, ends_at, created_by)
    VALUES (campaign_id, 'Roles test', admin_id, now() + interval '1 day', admin_id);
  INSERT INTO asset (id, campaign_id, name, created_by)
    VALUES (asset_id, campaign_id, 'Asset', maker_id), (other_asset_id, campaign_id, 'Other asset', maker_id);
  INSERT INTO asset_version (id, asset_id, version_no, status, r2_key, sha256, original_name, mime, size_bytes, page_count, prepared_by)
    VALUES
      (version_id, asset_id, 1, 'in_review', 'test/a', repeat('0', 64), 'a.png', 'image/png', 1, 1, maker_id),
      (other_version_id, other_asset_id, 1, 'in_review', 'test/b', repeat('0', 64), 'b.png', 'image/png', 1, 1, maker_id);
  -- An approval needs every check settled with no FAIL (migration 0002), so the rows below pass all three.
  INSERT INTO check_run (id, version_id, check_type, round, status)
    SELECT gen_random_uuid(), v, c, 1, 'succeeded' FROM unnest(ARRAY[version_id, other_version_id]) v, unnest(ARRAY['logo', 'brand', 'mas']) c;
  INSERT INTO check_result (id, run_id, version_id, check_type, model_score, final_score, band, reason, uncertainty, model_id, prompt_version, schema_version, raw_ref)
    SELECT gen_random_uuid(), r.id, r.version_id, r.check_type, 100, 100, 'pass', 'r', 'low', 'm', 'p', '1', 'k'
    FROM check_run r WHERE r.version_id IN (test.version_id, test.other_version_id);

  -- AC-ROLE-04.1 rejects the version preparer's direct decision insert.
  BEGIN
    INSERT INTO decision (id, display_id, version_id, kind, actor_role, actor_id, idempotency_key)
      VALUES (gen_random_uuid(), 'APR-test-denied', version_id, 'approve', 'checker', maker_id, 'test-self-approval');
    RAISE EXCEPTION 'Expected the maker decision to be refused';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME;
    IF failed_constraint <> 'decision_separation_of_duties' THEN RAISE; END IF;
  END;

  INSERT INTO decision (id, display_id, version_id, kind, actor_role, actor_id, idempotency_key)
    VALUES
      (approval_id, 'APR-test-a', version_id, 'approve', 'checker', checker_id, 'test-approval-a'),
      (other_approval_id, 'APR-test-b', other_version_id, 'approve', 'checker', admin_id, 'test-approval-b');
  -- Only approved versions reach the separation rules of a release (gate 1, migration 0003).
  UPDATE asset_version av SET status = 'approved' WHERE av.id IN (test.version_id, test.other_version_id);

  BEGIN
    INSERT INTO release (id, version_id, approval_id, pack_ids, sha256, released_by, manifest)
      VALUES (gen_random_uuid(), version_id, approval_id, '{}'::uuid[], repeat('0', 64), maker_id, '{}'::jsonb);
    RAISE EXCEPTION 'Expected the maker release to be refused';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME;
    IF failed_constraint <> 'release_separation_of_duties' THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO release (id, version_id, approval_id, pack_ids, sha256, released_by, manifest)
      VALUES (gen_random_uuid(), version_id, approval_id, '{}'::uuid[], repeat('0', 64), checker_id, '{}'::jsonb);
    RAISE EXCEPTION 'Expected the approving Checker release to be refused';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME;
    IF failed_constraint <> 'release_separation_of_duties' THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO release (id, version_id, approval_id, pack_ids, sha256, released_by, manifest)
      VALUES (gen_random_uuid(), version_id, other_approval_id, '{}'::uuid[], repeat('0', 64), checker_id, '{}'::jsonb);
    RAISE EXCEPTION 'Expected an approval for the other version to be refused';
  EXCEPTION WHEN check_violation THEN
    -- The release gates (migration 0003) look at the approval first and name it in the message.
    GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME, failed_message = MESSAGE_TEXT;
    IF failed_constraint <> 'release_approval_matches_version' AND failed_message NOT LIKE '%is not an approval of version%' THEN RAISE; END IF;
  END;

  INSERT INTO release (id, version_id, approval_id, pack_ids, sha256, released_by, manifest)
    VALUES (gen_random_uuid(), version_id, approval_id, '{}'::uuid[], repeat('0', 64), admin_id, '{}'::jsonb);
END;
$$;

ROLLBACK;
