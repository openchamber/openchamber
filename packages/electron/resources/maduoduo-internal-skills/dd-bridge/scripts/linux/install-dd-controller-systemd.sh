#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"

require_root
ensure_dirs
require_bin python3 "$PYTHON_BIN"
SERVICE_PATH="$SYSTEMD_DIR/$SERVICE_CONTROLLER"

cat > "$SERVICE_PATH" <<EOF
[Unit]
Description=Maduoduo DD Controller
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$SKILL_DIR
ExecStart=$PYTHON_BIN -B $SKILL_DIR/feishu_long_connection_client.py
Restart=always
RestartSec=5
Environment=DD_BRIDGE_CONFIG=$CONFIG_PATH
Environment=DD_BRIDGE_STATE_DIR=$STATE_DIR
Environment=DD_BRIDGE_LOG_DIR=$LOG_DIR
Environment=OPENCODE_CONTROL_ADAPTER=${OPENCODE_CONTROL_ADAPTER:-cli}
Environment=OPENCODE_CLI_ADAPTER_ALLOW_SEND=${OPENCODE_CLI_ADAPTER_ALLOW_SEND:-true}
Environment=OPENCODE_CONTEXT_WINDOW=${OPENCODE_CONTEXT_WINDOW:-256000}
Environment=OPENCODE_CONTEXT_LIMIT_TOKENS=${OPENCODE_CONTEXT_LIMIT_TOKENS:-256000}
Environment=OPENCODE_SERVER_URL=${OPENCODE_SERVER_URL:-http://127.0.0.1:4096}
Environment=DD_BRIDGE_NEW_SESSION_DIRECTORY=${DD_BRIDGE_NEW_SESSION_DIRECTORY:-${OPENCODE_WORKING_DIR:-}}
Environment=OPENCODE_WORKING_DIR=${OPENCODE_WORKING_DIR:-}
Environment=OPENCODE_DB_PATH=${OPENCODE_DB_PATH:-}
Environment=OPENCHAMBER_DATA_DIR=${OPENCHAMBER_DATA_DIR:-}
Environment=OPENCODE_ADAPTER_TIMEOUT_SECONDS=${OPENCODE_ADAPTER_TIMEOUT_SECONDS:-3600}
Environment=OPENCODE_SERVER_TIMEOUT_SECONDS=${OPENCODE_SERVER_TIMEOUT_SECONDS:-3600}
Environment=DD_BRIDGE_EVENT_TIMEOUT_SECONDS=${DD_BRIDGE_EVENT_TIMEOUT_SECONDS:-3600}
Environment=PATH=/root/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
StandardOutput=append:$LOG_DIR/dd-controller.log
StandardError=append:$LOG_DIR/dd-controller.err.log

[Install]
WantedBy=multi-user.target
EOF

systemctl_reload
systemctl enable "$SERVICE_CONTROLLER"
systemctl restart "$SERVICE_CONTROLLER"
echo "installed $SERVICE_CONTROLLER at $SERVICE_PATH"
