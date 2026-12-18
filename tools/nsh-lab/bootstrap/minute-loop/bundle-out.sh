#!/usr/bin/env bash
# bundle-out.sh ENTRY DESCRIPTION OUT — the watcher's bundler, run outside the lane's memory cap.
# At most BUNDLE_SLOTS (default 2) bundles at a time per host, each in its own transient unit
# (3 GiB cap, low CPU weight so the browsers stay responsive).
set -euo pipefail
[[ -z ${LANE_NSPID:-} ]] || { echo 'Private mount namespaces require a dedicated launcher' >&2; exit 2; }
kit=$(cd "$(dirname "$0")" && pwd)
[[ ${BUNDLE_SLOTS:-2} =~ ^[1-9][0-9]?$ ]] || exit 2
[[ -x "$kit/live_bundle" ]] || exit 2
export XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
exec systemd-run --user --quiet --wait --pipe --collect -p MemoryMax=3G -p MemorySwapMax=0 -p RuntimeMaxSec=180 -p Nice=10 -p CPUWeight=50 \
  /bin/bash -c 'kit=$1; slots=$2; shift 2
    while :; do
      for ((s=1; s<=slots; s++)); do exec 9>"$kit/bundle.$s.lock"; flock -n 9 && exec "$@"; done
      sleep 0.2
    done' bundle "$kit" "${BUNDLE_SLOTS:-2}" \
  "$kit/live_bundle" "$@"
