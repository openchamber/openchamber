#!/usr/bin/env bash
set -euo pipefail
server=$(realpath -e "${1:?Pass the ordinary Blood binary}")
core=$(realpath -e "${2:?Pass opencode-server/serve.mjs}")
cd "$(dirname "$0")"
exec unshare -Urnm bash -ec '
  umask 077
  # A machine-wide plugin retires the managed tool connection by design.
  if [[ -d /etc/opencode ]]; then mount -t tmpfs -o mode=700 tmpfs /etc/opencode; fi
  if [[ $3 == oauth ]]; then
    exec bash ../guest-account/live.sh "$1" "$2"
  fi
  mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
  ip link set lo up
  exec node live.mjs "$1" "$2"
' _ "$server" "$core" "${3:-oauth}"
