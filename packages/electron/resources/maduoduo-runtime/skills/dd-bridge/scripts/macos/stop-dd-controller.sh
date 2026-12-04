#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
PLIST=$(plist_path "$LABEL_CONTROLLER")
launchctl bootout "$(launch_domain)" "$PLIST" 2>/dev/null || launchctl kill TERM "$(launch_domain)/$LABEL_CONTROLLER" 2>/dev/null || true
echo "stopped $LABEL_CONTROLLER"
