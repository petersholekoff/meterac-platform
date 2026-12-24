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

# Не позволявай на cron и ръчен старт да пишат едновременно един и същ архив.
LOCK="/tmp/backup-db.lock"
exec 9>"$LOCK"
flock -n 9 || { echo "$(date) SKIP: вече тече backup на базата" >&2; exit 0; }

# 3 бързи опита, после 4-ти след 30 мин. при грешка.
attempt=1
while [ "$attempt" -le 4 ]; do
  if node scripts/backup-db.mjs "$@"; then
    exit 0
  fi
  echo "$(date) BACKUP_DB_RETRY attempt=$attempt" >&2
  attempt=$((attempt+1))
  if [ "$attempt" -le 4 ]; then
    if [ "$attempt" -le 3 ]; then
      sleep 10
    else
      sleep 1800
    fi
  fi
done
echo "$(date) BACKUP_DB_FAIL: 4 неуспешни опита" >&2
exit 1
