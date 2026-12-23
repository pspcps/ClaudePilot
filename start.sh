#!/usr/bin/env bash
set -euo pipefail

# ClaudePilot one-command local setup & launcher
# Note: TCP ports must be 1–65535 (123456 is invalid), so default is 12345.
# Usage:
#   ./start.sh            # starts on http://127.0.0.1:12345
#   ./start.sh 4310       # starts on a custom port
#   SKIP_HOOKS=1 ./start.sh  # skip ~/.claude/settings.json hook setup

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${1:-${PORT:-12345}}"
HOST="${HOST:-127.0.0.1}"

# Validate TCP port range (1-65535)
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  echo "Error: Invalid port '$PORT'. TCP ports must be between 1 and 65535."
  echo "Example: ./start.sh 12345"
  exit 1
fi

# Verify Node.js 22+ (required for built-in node:sqlite + FTS5)
if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is not installed. Please install Node.js 22 or newer."
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Error: Node.js 22+ is required (found v$(node -v | sed 's/^v//'))."
  exit 1
fi

# Install dependencies if missing (or if --reinstall is passed)
if [ ! -d "$SCRIPT_DIR/node_modules" ] || [ "${REINSTALL:-0}" = "1" ]; then
  echo "Installing dependencies..."
  npm install
fi

# Install/update realtime Claude Code hooks pointing to this port
if [ "${SKIP_HOOKS:-0}" != "1" ] && [ -f "$SCRIPT_DIR/scripts/setup-local.mjs" ]; then
  echo "Configuring local Claude Code hooks for http://${HOST}:${PORT}..."
  CLAUDEPILOT_URL="http://${HOST}:${PORT}" node "$SCRIPT_DIR/scripts/setup-local.mjs" "$PORT"
fi

URL="http://${HOST}:${PORT}"
echo ""
echo "Starting ClaudePilot at ${URL}"
echo "Watching ~/.claude/projects/ read-only for realtime session sync."
echo "Press Ctrl+C to stop."
echo ""

# Open browser once server is ready (macOS / Linux)
if [ "${NO_OPEN:-0}" != "1" ]; then
  (
    for _ in $(seq 1 40); do
      if curl -sf "${URL}/api/sync/status" >/dev/null 2>&1; then
        if command -v open >/dev/null 2>&1; then
          open "$URL" >/dev/null 2>&1 || true
        elif command -v xdg-open >/dev/null 2>&1; then
          xdg-open "$URL" >/dev/null 2>&1 || true
        fi
        break
      fi
      sleep 0.25
    done
  ) &
fi

export HOST
export PORT
export CLAUDEPILOT_URL="$URL"
exec npm run dev
