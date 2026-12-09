#!/bin/sh
set -eu
. "$(dirname -- "$0")/common.sh"
require_root
systemctl stop "$SERVICE_CONTROLLER"
