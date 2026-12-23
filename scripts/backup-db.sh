#!/usr/bin/env bash
# Wrapper за cron: backup на SQLite базата към диск за бекъпи.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin"
# Локална конфигурация (METERAC_BACKUP_DIR и др.) — не се вкарва в git.
if [ -f data/backup.env ]; then
  set -a
  # shellcheck disable=SC1091
  . data/backup.env
  set +a
fi
exec node scripts/backup-db.mjs "$@"
