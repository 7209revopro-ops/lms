#!/usr/bin/env bash
#
# Checks the demo inside this server (src/demo): a throwaway mongod stands in for the live database, two processes of
# the real server run against it as they would behind nginx, and a demo person comes in with a pass as Root's demo
# signs it. Everything is torn down after. Needs mongod on PATH.
#
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${DEMO_CHECK_MONGO_PORT:-27441}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/demo-check.XXXXXX")"
if lsof -ti:"$PORT" >/dev/null 2>&1; then echo "Port $PORT is already in use. Set DEMO_CHECK_MONGO_PORT." >&2; exit 1; fi
mkdir -p "$WORK/db"
mongod --dbpath "$WORK/db" --port "$PORT" --bind_ip 127.0.0.1 --nounixsocket --quiet >"$WORK/mongod.log" 2>&1 &
DB=$!
trap 'code=$?; kill $DB 2>/dev/null || true; wait $DB 2>/dev/null || true; rm -rf "$WORK"; exit $code' EXIT INT TERM
for _ in $(seq 1 60); do lsof -ti:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 && break; sleep 0.2; done
cd "$REPO"
DATABASE_URL="mongodb://127.0.0.1:$PORT/lms-scratch" DOTENV_CONFIG_PATH=/nonexistent \
  JWT_ACCESS_SECRET=only-so-that-the-code-loads-0123456789 JWT_REFRESH_SECRET=only-so-that-the-code-loads-0123456789 \
  bun --no-env-file run scripts/demo-check.ts
