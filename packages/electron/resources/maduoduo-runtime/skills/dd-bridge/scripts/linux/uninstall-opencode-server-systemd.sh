#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
require_root
systemctl disable --now "$SERVICE_SERVER" 2>/dev/null || true
rm -f "$SYSTEMD_DIR/$SERVICE_SERVER"
systemctl_reload
echo "uninstalled $SERVICE_SERVER"
