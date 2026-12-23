#!/usr/bin/env bash
# Периодична проверка на здравето на API-то (cron).
# Логва в data/health.log; при зададен METERAC_ALERT_WEBHOOK праща POST с {"text": ...}.
set -uo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/usr/bin:/bin"

URL="${METERAC_HEALTH_URL:-http://127.0.0.1:8787/api/health}"
LOG="data/health.log"
STATE="data/health.state"
mkdir -p data

BODY_FILE="$(mktemp)"
CODE="$(curl -sS --noproxy '*' --max-time 15 -o "$BODY_FILE" -w '%{http_code}' "$URL" 2>/dev/null)" || CODE="000"
BODY="$(cat "$BODY_FILE" 2>/dev/null || true)"
rm -f "$BODY_FILE"

NOW="$(date -Is)"
PREV="ok"
[ -f "$STATE" ] && PREV="$(cat "$STATE" 2>/dev/null || echo ok)"

if [ "$CODE" = "200" ] && printf '%s' "$BODY" | grep -q '"ok":true'; then
  if [ "$PREV" != "ok" ]; then
    echo "[$NOW] OK — възстановено" >> "$LOG"
  fi
  echo ok > "$STATE"
  exit 0
fi

echo "[$NOW] FAIL http=$CODE body=$BODY" >> "$LOG"
echo fail > "$STATE"

if [ -n "${METERAC_ALERT_WEBHOOK:-}" ]; then
  TEXT="MeterAC health FAIL (http=$CODE): ${BODY:0:400}"
  PAYLOAD="$(node -e 'process.stdout.write(JSON.stringify({ text: process.argv[1] }))' "$TEXT")"
  curl -sS --max-time 10 -X POST -H 'Content-Type: application/json' \
    -d "$PAYLOAD" "$METERAC_ALERT_WEBHOOK" >/dev/null 2>&1 || true
fi
exit 1
