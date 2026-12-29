#!/usr/bin/env bash
# Wrapper за cron: проверка на правилата за известия (data/alerts.json).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin"
# Локална конфигурация (METERAC_ALERTS_WEBHOOK) — не се вкарва в git.
if [ -f data/alerts.env ]; then
  set -a
  # shellcheck disable=SC1091
  . data/alerts.env
  set +a
fi

LOCK="/tmp/meterac-alerts.lock"
exec 9>"$LOCK"
flock -n 9 || { echo "$(date -Is) SKIP: вече тече проверка на известията" >&2; exit 0; }

exec node scripts/check-alerts.mjs "$@"
