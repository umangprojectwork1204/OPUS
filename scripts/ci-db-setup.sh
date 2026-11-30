#!/usr/bin/env bash
# Creates the three OPUS roles and the databases on a fresh PostgreSQL (CI or local).
# Usage: PGHOST=localhost PGPORT=5432 PGUSER=postgres PGPASSWORD=postgres scripts/ci-db-setup.sh
set -euo pipefail
psql -v ON_ERROR_STOP=1 -c "CREATE ROLE opus_owner LOGIN PASSWORD 'opus'"
psql -v ON_ERROR_STOP=1 -c "CREATE ROLE opus_app LOGIN PASSWORD 'opus'"
psql -v ON_ERROR_STOP=1 -c "CREATE ROLE opus_backup LOGIN PASSWORD 'opus' BYPASSRLS"
psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE opus OWNER opus_owner"
psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE opus_test OWNER opus_owner"
