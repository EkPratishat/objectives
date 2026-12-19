#!/usr/bin/env bash
# Nightly SQLite backup (contains ciphertext only). Usage: backup.sh /path/to/objectives.db /path/to/backup/dir
set -euo pipefail
DB="${1:?db path}"; DEST="${2:?backup dir}"
mkdir -p "$DEST"
sqlite3 "$DB" ".backup '$DEST/objectives-$(date +%F).db'"
find "$DEST" -name 'objectives-*.db' -mtime +14 -delete
