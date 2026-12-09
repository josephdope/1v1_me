#!/usr/bin/env bash
set -euo pipefail
PORT="${1:-8080}"
echo "Starting ECHO 1v1 prototype at http://localhost:${PORT}"
python3 -m http.server "${PORT}"
