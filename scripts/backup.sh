#!/usr/bin/env bash
# Backup: PostgreSQL (custom format) + document storage, with SHA-256 checksums.
# Usage: PGURL=postgresql://opus_backup:...@host:5432/opus STORAGE_DIR=./backend/var/storage scripts/backup.sh /backups
# PGURL must use the read-only opus_backup role (BYPASSRLS), see migration 0004.
set -euo pipefail
DEST="${1:?destination directory}"
: "${PGURL:?set PGURL (opus_backup role)}"
STORAGE_DIR="${STORAGE_DIR:-./backend/var/storage}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$DEST/opus-$STAMP"
mkdir -p "$OUT"
pg_dump --format=custom --no-owner --file "$OUT/db.dump" "$PGURL"
tar -C "$STORAGE_DIR" -czf "$OUT/storage.tar.gz" .
( cd "$OUT" && sha256sum db.dump storage.tar.gz > SHA256SUMS )
echo "Backup written to $OUT"
