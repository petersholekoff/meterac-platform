#!/usr/bin/env bash
# Wrapper за cron: Web Push известия за наблюдаваните станции.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin"

LOCK="/tmp/meterac-push.lock"
exec 9>"$LOCK"
flock -n 9 || { echo "$(date -Is) SKIP: вече тече проверка за push известия" >&2; exit 0; }

exec node scripts/check-push.mjs "$@"
