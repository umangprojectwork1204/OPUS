#!/usr/bin/env bash
# Restore into an EMPTY database and storage directory, verify checksums first.
# Usage: PGURL=postgresql://opus_owner:...@host:5432/opus_restore STORAGE_DIR=/path/new-storage scripts/restore.sh /backups/opus-<stamp>
set -euo pipefail
SRC="${1:?backup directory}"
: "${PGURL:?set PGURL (owner role) of an empty database}"
: "${STORAGE_DIR:?set STORAGE_DIR (empty directory)}"
( cd "$SRC" && sha256sum --check --quiet SHA256SUMS )
pg_restore --no-owner --exit-on-error --dbname "$PGURL" "$SRC/db.dump"
mkdir -p "$STORAGE_DIR"
tar -C "$STORAGE_DIR" -xzf "$SRC/storage.tar.gz"
echo "Restore complete. Next: verify with GET /api/v1/audit/verify for each tenant."
