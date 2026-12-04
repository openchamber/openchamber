#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SKILL_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
LABEL_CONTROLLER="com.maduoduo.dd-controller"
LABEL_SERVER="com.maduoduo.opencode-server"
LAUNCH_DIR="$HOME/Library/LaunchAgents"
STATE_DIR="${DD_BRIDGE_STATE_DIR:-$HOME/Library/Application Support/dd-bridge}"
LOG_DIR="${DD_BRIDGE_LOG_DIR:-$HOME/Library/Logs/dd-bridge}"
CONFIG_PATH="${DD_BRIDGE_CONFIG:-$HOME/.config/opencode/dd-bridge/config.json}"
DEFAULT_VENV_PYTHON="$HOME/.config/opencode/dd-bridge/.venv/bin/python"
if [ -n "${PYTHON_BIN:-}" ]; then
  PYTHON_BIN="$PYTHON_BIN"
elif [ -x "$DEFAULT_VENV_PYTHON" ]; then
  PYTHON_BIN="$DEFAULT_VENV_PYTHON"
else
  PYTHON_BIN="$(command -v python3 || true)"
fi
OPENCODE_BIN="${OPENCODE_COMMAND:-$(command -v opencode || true)}"
OPENCODE_WORKING_DIR="${OPENCODE_WORKING_DIR:-}"

ensure_dirs() {
  mkdir -p "$LAUNCH_DIR" "$STATE_DIR/long-connection" "$STATE_DIR/opencode-server" "$STATE_DIR/dd-controller" "$LOG_DIR"
  if [ -n "$OPENCODE_WORKING_DIR" ]; then
    mkdir -p "$OPENCODE_WORKING_DIR"
  fi
}

require_bin() {
  name="$1"
  value="$2"
  if [ -z "$value" ]; then
    echo "missing required executable: $name" >&2
    exit 1
  fi
}

launch_domain() {
  echo "gui/$(id -u)"
}

plist_path() {
  echo "$LAUNCH_DIR/$1.plist"
}

is_loaded() {
  launchctl print "$(launch_domain)/$1" >/dev/null 2>&1
}

bootstrap_if_needed() {
  label="$1"
  plist="$2"
  if is_loaded "$label"; then
    return 0
  fi
  if [ ! -f "$plist" ]; then
    echo "missing LaunchAgent plist: $plist" >&2
    exit 1
  fi
  launchctl enable "$(launch_domain)/$label" 2>/dev/null || true
  launchctl bootstrap "$(launch_domain)" "$plist"
}

json_bool() {
  if [ "$1" = "true" ]; then printf true; else printf false; fi
}
