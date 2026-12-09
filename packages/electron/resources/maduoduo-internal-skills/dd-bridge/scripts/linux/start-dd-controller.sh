#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
require_root
systemctl restart "$SERVICE_CONTROLLER"
