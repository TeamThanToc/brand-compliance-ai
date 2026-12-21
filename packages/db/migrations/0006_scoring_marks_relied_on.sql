-- Owner: M2 (Ownership.md). Allowed marks Check 01 relied on, re-checked by release gate 6 (FR-REL-02; Data.md v0.5;
-- bug report item 6). Expand only: nullable with no default, so existing rows are not rewritten; null marks a
-- result written before this column.
ALTER TABLE "check_result" ADD COLUMN IF NOT EXISTS "marks_relied_on" uuid[];
