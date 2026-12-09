#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SKILL_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
SERVICE_CONTROLLER="maduoduo-dd-controller.service"
SERVICE_SERVER="maduoduo-opencode-server.service"
SYSTEMD_DIR="${DD_BRIDGE_SYSTEMD_DIR:-/etc/systemd/system}"
STATE_DIR="${DD_BRIDGE_STATE_DIR:-/var/lib/dd-bridge}"
LOG_DIR="${DD_BRIDGE_LOG_DIR:-/var/log/dd-bridge}"
CONFIG_PATH="${DD_BRIDGE_CONFIG:-/etc/dd-bridge/config.json}"
DEFAULT_VENV_PYTHON="/opt/dd-bridge/.venv/bin/python"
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
  mkdir -p "$SYSTEMD_DIR" "$STATE_DIR/long-connection" "$STATE_DIR/opencode-server" "$STATE_DIR/dd-controller" "$STATE_DIR/opencode-control" "$LOG_DIR" "$(dirname -- "$CONFIG_PATH")"
  if [ -n "$OPENCODE_WORKING_DIR" ]; then
    mkdir -p "$OPENCODE_WORKING_DIR"
  fi
}

require_root() {
  if [ "$(id -u)" -ne 0 ]; then
    echo "must run as root" >&2
    exit 1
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

systemctl_reload() {
  systemctl daemon-reload
}
