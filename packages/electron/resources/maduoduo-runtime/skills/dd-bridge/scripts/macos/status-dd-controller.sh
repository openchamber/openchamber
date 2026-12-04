#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
STATUS="$STATE_DIR/long-connection/status.json"
PID_FILE="$STATE_DIR/long-connection/dd-controller.pid"
PID=""
[ -f "$PID_FILE" ] && PID=$(cat "$PID_FILE" 2>/dev/null || true)
RUNNING=false
[ -n "$PID" ] && ps -p "$PID" >/dev/null 2>&1 && RUNNING=true
CONNECTED=false
if [ -f "$STATUS" ]; then
  CONNECTED=$($PYTHON_BIN - <<PY
import json
try:
    data=json.load(open("$STATUS", encoding="utf-8"))
    print("true" if data.get("connected") else "false")
except Exception:
    print("false")
PY
)
fi
LOADED=false
is_loaded "$LABEL_CONTROLLER" && LOADED=true
echo "Service      : dd-controller"
echo "LaunchLabel  : $LABEL_CONTROLLER"
echo "Loaded       : $LOADED"
echo "Running      : $RUNNING"
echo "Pid          : $PID"
echo "HealthOk     : $CONNECTED"
echo "Connected    : $CONNECTED"
echo "StateDir     : $STATE_DIR/long-connection"
echo "StatusPath   : $STATUS"
echo "LogPath      : $LOG_DIR/dd-controller.log"
echo "ErrPath      : $LOG_DIR/dd-controller.err.log"
[ "$RUNNING" = true ] && [ "$CONNECTED" = true ]
