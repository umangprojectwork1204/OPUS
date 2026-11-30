-- Runtime role without table ownership, so row-level security always applies to the API.
CREATE ROLE opus_app LOGIN PASSWORD 'opus';
-- Read-only backup role: forced RLS hides rows even from the owner, so pg_dump needs BYPASSRLS.
CREATE ROLE opus_backup LOGIN PASSWORD 'opus' BYPASSRLS;
