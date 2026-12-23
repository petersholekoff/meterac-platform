#!/usr/bin/env bash
# Wrapper за cron: backup на SQLite базата към диск за бекъпи.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin"
exec node scripts/backup-db.mjs "$@"
