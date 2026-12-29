#!/usr/bin/env bash
# Wrapper за cron: стартира ingest команда с правилен PATH и работна директория.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin"
exec npm run ingest -- "$@"
