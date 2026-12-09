#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"

ensure_dirs
require_bin python3 "$PYTHON_BIN"
PLIST=$(plist_path "$LABEL_CONTROLLER")

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL_CONTROLLER</string>
  <key>ProgramArguments</key>
  <array>
    <string>$PYTHON_BIN</string>
    <string>-B</string>
    <string>$SKILL_DIR/feishu_long_connection_client.py</string>
  </array>
  <key>WorkingDirectory</key><string>$SKILL_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>DD_BRIDGE_CONFIG</key><string>$CONFIG_PATH</string>
    <key>DD_BRIDGE_STATE_DIR</key><string>$STATE_DIR</string>
    <key>DD_BRIDGE_LOG_DIR</key><string>$LOG_DIR</string>
    <key>OPENCODE_CONTROL_ADAPTER</key><string>${OPENCODE_CONTROL_ADAPTER:-cli}</string>
    <key>OPENCODE_CLI_ADAPTER_ALLOW_SEND</key><string>${OPENCODE_CLI_ADAPTER_ALLOW_SEND:-true}</string>
    <key>OPENCODE_CONTEXT_WINDOW</key><string>${OPENCODE_CONTEXT_WINDOW:-256000}</string>
    <key>OPENCODE_CONTEXT_LIMIT_TOKENS</key><string>${OPENCODE_CONTEXT_LIMIT_TOKENS:-256000}</string>
    <key>OPENCODE_SERVER_URL</key><string>${OPENCODE_SERVER_URL:-http://127.0.0.1:4096}</string>
    <key>DD_BRIDGE_NEW_SESSION_DIRECTORY</key><string>${DD_BRIDGE_NEW_SESSION_DIRECTORY:-${OPENCODE_WORKING_DIR:-}}</string>
    <key>OPENCODE_WORKING_DIR</key><string>${OPENCODE_WORKING_DIR:-}</string>
    <key>OPENCODE_DB_PATH</key><string>${OPENCODE_DB_PATH:-}</string>
    <key>OPENCHAMBER_DATA_DIR</key><string>${OPENCHAMBER_DATA_DIR:-}</string>
    <key>OPENCODE_ADAPTER_TIMEOUT_SECONDS</key><string>${OPENCODE_ADAPTER_TIMEOUT_SECONDS:-3600}</string>
    <key>OPENCODE_SERVER_TIMEOUT_SECONDS</key><string>${OPENCODE_SERVER_TIMEOUT_SECONDS:-3600}</string>
    <key>DD_BRIDGE_EVENT_TIMEOUT_SECONDS</key><string>${DD_BRIDGE_EVENT_TIMEOUT_SECONDS:-3600}</string>
    <key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StandardOutPath</key><string>$LOG_DIR/dd-controller.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/dd-controller.err.log</string>
</dict>
</plist>
EOF

if is_loaded "$LABEL_CONTROLLER"; then
  launchctl bootout "$(launch_domain)/$LABEL_CONTROLLER" 2>/dev/null || true
fi
launchctl enable "$(launch_domain)/$LABEL_CONTROLLER" 2>/dev/null || true
launchctl bootstrap "$(launch_domain)" "$PLIST" || {
  sleep 1
  launchctl enable "$(launch_domain)/$LABEL_CONTROLLER" 2>/dev/null || true
  launchctl bootstrap "$(launch_domain)" "$PLIST"
}
launchctl kickstart -k "$(launch_domain)/$LABEL_CONTROLLER" 2>/dev/null || true
echo "installed $LABEL_CONTROLLER at $PLIST"
