#!/usr/bin/env bash
# npm run share: build, run the whole app on one port (8080) and open a public Cloudflare quick tunnel to it.
# The link works only while this window is open and the laptop is awake. A new link is made every time.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
PORT=8080
if lsof -iTCP:$PORT -sTCP:LISTEN -n -P >/dev/null 2>&1; then
  echo "Port $PORT is already in use. Stop 'npm run dev' (Ctrl+C) first."; exit 1
fi
command -v cloudflared >/dev/null || { echo "cloudflared is missing: brew install cloudflared"; exit 1; }
VITE_API_URL="" npm run build   # one port: the page and the API share an address
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
# only this laptop can reach the port directly; visitors come through the tunnel
PORT=$PORT HOST=127.0.0.1 TRUST_PROXY=true npm start &
APP=$!
for _ in $(seq 60); do curl -fs "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break; kill -0 $APP 2>/dev/null || exit 1; sleep 1; done
curl -fs "http://127.0.0.1:$PORT/health" >/dev/null || { echo "The app did not start."; exit 1; }
echo "App is up. Opening the public link..."

LOG=$(mktemp)
for attempt in 1 2 3 4; do
  : > "$LOG"
  # caffeinate: no sleep while sharing (closing the lid still sleeps)
  caffeinate -i cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT" > "$LOG" 2>&1 &
  TUNNEL=$!
  URL=""; OK=""
  for _ in $(seq 45); do
    sleep 2
    kill -0 $TUNNEL 2>/dev/null || break
    URL=$(grep -oE "https://[a-z0-9-]+\.trycloudflare\.com" "$LOG" | head -1 || true)
    [ -n "$URL" ] || continue
    # ask a public DNS server directly: this laptop may remember an early "no such name" for a minute
    HOSTNAME_ONLY=${URL#https://}
    IP=$(dig +short +time=2 +tries=1 @1.1.1.1 "$HOSTNAME_ONLY" 2>/dev/null | grep -E '^[0-9.]+$' | head -1 || true)
    if [ -n "$IP" ] && curl -fs --max-time 5 --resolve "$HOSTNAME_ONLY:443:$IP" "$URL/health" >/dev/null 2>&1; then OK=1; break; fi
  done
  if [ -n "$OK" ]; then
    echo
    echo "  PUBLIC LINK (tested): $URL"
    echo "  It works only while this window is open and the laptop is awake. Ctrl+C stops sharing."
    echo
    wait $TUNNEL || true
    echo "The tunnel closed. Run 'npm run share' again for a new link."
    exit 1
  fi
  echo "Cloudflare gave a link that does not work (attempt $attempt); asking for a new one..."
  kill $TUNNEL 2>/dev/null || true
  wait $TUNNEL 2>/dev/null || true
done
echo "No working link after 4 tries. Check the internet connection, or try again later. Last messages:"
tail -5 "$LOG"
exit 1
