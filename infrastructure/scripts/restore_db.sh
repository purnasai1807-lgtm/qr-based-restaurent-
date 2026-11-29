#!/usr/bin/env bash
set -euo pipefail
BACKUP_FILE="${1:?Usage: restore_db.sh <backup_file> [target_db]}"
TARGET_DB="${2:-dineos_restore_verify}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-dineos}"
psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${TARGET_DB};"
psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${TARGET_DB} OWNER ${DB_USER};"
psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$TARGET_DB" -v ON_ERROR_STOP=1 -f "$BACKUP_FILE"
echo "Restored $BACKUP_FILE into $TARGET_DB"
