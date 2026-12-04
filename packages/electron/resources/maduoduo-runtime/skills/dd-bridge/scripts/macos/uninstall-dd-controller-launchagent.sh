#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
PLIST=$(plist_path "$LABEL_CONTROLLER")
launchctl bootout "$(launch_domain)" "$PLIST" 2>/dev/null || true
rm -f "$PLIST"
echo "uninstalled $LABEL_CONTROLLER"
