-- Runtime role without table ownership, so row-level security always applies to the API.
CREATE ROLE opus_app LOGIN PASSWORD 'opus';
