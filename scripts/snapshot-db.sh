#!/usr/bin/env bash
# Wrapper за cron: дневен snapshot на размера на базата (db_snapshots).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin"

LOCK="/tmp/meterac-snapshot.lock"
exec 9>"$LOCK"
flock -n 9 || { echo "$(date -Is) SKIP: вече тече snapshot на базата" >&2; exit 0; }

exec node scripts/snapshot-db.mjs "$@"
