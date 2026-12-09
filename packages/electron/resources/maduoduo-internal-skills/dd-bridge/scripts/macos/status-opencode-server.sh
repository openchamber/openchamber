#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
HEALTH_URL="${OPENCODE_SERVER_URL:-http://127.0.0.1:4096}/global/health"
HEALTH=false
if command -v curl >/dev/null 2>&1; then
  curl -fsS "$HEALTH_URL" >/dev/null 2>&1 && HEALTH=true
fi
PID=$(pgrep -f "opencode.*serve.*4096" | head -n 1 || true)
RUNNING=false
[ -n "$PID" ] && RUNNING=true
LOADED=false
is_loaded "$LABEL_SERVER" && LOADED=true
echo "Service      : opencode-server"
echo "LaunchLabel  : $LABEL_SERVER"
echo "Loaded       : $LOADED"
echo "Running      : $RUNNING"
echo "Pid          : $PID"
echo "Url          : ${OPENCODE_SERVER_URL:-http://127.0.0.1:4096}"
echo "HealthUrl    : $HEALTH_URL"
echo "HealthOk     : $HEALTH"
echo "LogPath      : $LOG_DIR/opencode-server.log"
echo "ErrPath      : $LOG_DIR/opencode-server.err.log"
[ "$RUNNING" = true ] && [ "$HEALTH" = true ]
