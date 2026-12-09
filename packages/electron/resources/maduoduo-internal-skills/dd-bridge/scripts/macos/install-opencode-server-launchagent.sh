#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"

ensure_dirs
require_bin opencode "$OPENCODE_BIN"
PLIST=$(plist_path "$LABEL_SERVER")

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL_SERVER</string>
  <key>ProgramArguments</key>
  <array>
    <string>$OPENCODE_BIN</string>
    <string>serve</string>
    <string>--port</string>
    <string>4096</string>
    <string>--hostname</string>
    <string>127.0.0.1</string>
  </array>
EOF
if [ -n "$OPENCODE_WORKING_DIR" ]; then
  cat >> "$PLIST" <<EOF
  <key>WorkingDirectory</key><string>$OPENCODE_WORKING_DIR</string>
EOF
fi
cat >> "$PLIST" <<EOF
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>DD_BRIDGE_STATE_DIR</key><string>$STATE_DIR</string>
    <key>DD_BRIDGE_LOG_DIR</key><string>$LOG_DIR</string>
    <key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StandardOutPath</key><string>$LOG_DIR/opencode-server.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/opencode-server.err.log</string>
</dict>
</plist>
EOF

if is_loaded "$LABEL_SERVER"; then
  launchctl bootout "$(launch_domain)/$LABEL_SERVER" 2>/dev/null || true
fi
launchctl enable "$(launch_domain)/$LABEL_SERVER" 2>/dev/null || true
launchctl bootstrap "$(launch_domain)" "$PLIST" || {
  sleep 1
  launchctl enable "$(launch_domain)/$LABEL_SERVER" 2>/dev/null || true
  launchctl bootstrap "$(launch_domain)" "$PLIST"
}
launchctl kickstart -k "$(launch_domain)/$LABEL_SERVER" 2>/dev/null || true
echo "installed $LABEL_SERVER at $PLIST"
