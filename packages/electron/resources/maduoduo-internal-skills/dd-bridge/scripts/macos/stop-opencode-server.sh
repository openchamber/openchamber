#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
PLIST=$(plist_path "$LABEL_SERVER")
launchctl bootout "$(launch_domain)" "$PLIST" 2>/dev/null || launchctl kill TERM "$(launch_domain)/$LABEL_SERVER" 2>/dev/null || true
echo "stopped $LABEL_SERVER"
