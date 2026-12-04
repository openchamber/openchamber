#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
require_root
systemctl disable --now "$SERVICE_CONTROLLER" 2>/dev/null || true
rm -f "$SYSTEMD_DIR/$SERVICE_CONTROLLER"
systemctl_reload
echo "uninstalled $SERVICE_CONTROLLER"
