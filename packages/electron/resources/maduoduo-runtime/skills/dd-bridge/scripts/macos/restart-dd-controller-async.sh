#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"

ensure_dirs
RUN_ID="$(date +%Y%m%d%H%M%S)-$$"
ASYNC_LOG="$STATE_DIR/long-connection/dd-controller-restart-$RUN_ID.log"
ASYNC_ERR="$STATE_DIR/long-connection/dd-controller-restart-$RUN_ID.err.log"

(
  echo "--- restart $(date -u +%Y-%m-%dT%H:%M:%SZ) ---"
  "$(dirname -- "$0")/stop-dd-controller.sh"
  "$(dirname -- "$0")/start-dd-controller.sh"
  echo "dd-controller async restart completed"
) >"$ASYNC_LOG" 2>"$ASYNC_ERR" &

echo "dd-controller async restart requested"
echo "logs: $ASYNC_LOG ; $ASYNC_ERR"
echo "check: scripts/macos/status-dd-controller.sh"
