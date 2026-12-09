#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"

require_root
ensure_dirs
require_bin opencode "$OPENCODE_BIN"
SERVICE_PATH="$SYSTEMD_DIR/$SERVICE_SERVER"

cat > "$SERVICE_PATH" <<EOF
[Unit]
Description=Maduoduo OpenCode Server API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EOF
if [ -n "$OPENCODE_WORKING_DIR" ]; then
  cat >> "$SERVICE_PATH" <<EOF
WorkingDirectory=$OPENCODE_WORKING_DIR
EOF
fi
cat >> "$SERVICE_PATH" <<EOF
ExecStart=$OPENCODE_BIN serve --port 4096 --hostname 127.0.0.1
Restart=always
RestartSec=5
Environment=DD_BRIDGE_STATE_DIR=$STATE_DIR
Environment=DD_BRIDGE_LOG_DIR=$LOG_DIR
Environment=PATH=/root/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
StandardOutput=append:$LOG_DIR/opencode-server.log
StandardError=append:$LOG_DIR/opencode-server.err.log

[Install]
WantedBy=multi-user.target
EOF

systemctl_reload
systemctl enable "$SERVICE_SERVER"
systemctl restart "$SERVICE_SERVER"
echo "installed $SERVICE_SERVER at $SERVICE_PATH"
