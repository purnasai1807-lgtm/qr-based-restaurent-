#!/usr/bin/env bash
set -euo pipefail
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-dineos}"
DB_NAME="${DB_NAME:-dineos}"
OUT_DIR="${OUT_DIR:-./backups}"
mkdir -p "$OUT_DIR"
OUT_FILE="${1:-$OUT_DIR/${DB_NAME}_$(date +%Y%m%d_%H%M%S).sql}"
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges -f "$OUT_FILE"
echo "Backup created: $OUT_FILE"
