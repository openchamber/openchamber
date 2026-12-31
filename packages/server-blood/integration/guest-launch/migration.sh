#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
server=$(realpath -e "${1:?Pass the ordinary Blood binary}")
exec unshare -Urnm bash -eu -c '
  umask 077
  mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
  ip link set lo up
  /usr/bin/node migration.mjs "$1"
' _ "$server"
