#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

PORT=8080
if lsof -iTCP:${PORT} -sTCP:LISTEN -t >/dev/null 2>&1; then
  PORT=8081
fi

URL="http://localhost:${PORT}"
echo "=========================================="
echo "  ECHO 1v1 — Adaptive Arena Simulator"
echo "=========================================="
echo "Opening ${URL} in your browser..."
echo "Keep this window open while playing."
echo "Press Ctrl+C or close this window to stop."
echo ""

(sleep 1 && open "${URL}") &
exec python3 -m http.server "${PORT}"
