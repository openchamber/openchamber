#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
bootstrap_if_needed "$LABEL_SERVER" "$(plist_path "$LABEL_SERVER")"
launchctl kickstart -k "$(launch_domain)/$LABEL_SERVER"
