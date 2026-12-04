#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
bootstrap_if_needed "$LABEL_CONTROLLER" "$(plist_path "$LABEL_CONTROLLER")"
launchctl kickstart -k "$(launch_domain)/$LABEL_CONTROLLER"
