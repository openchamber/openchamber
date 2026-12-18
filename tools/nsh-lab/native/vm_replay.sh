#!/bin/bash
set -eu
root=$(cd "$(dirname "$0")" && pwd)
machine() { python3 -EsB "$root/../integration/machine.py" "$@"; }
case "${1:-}" in import|clean) ;; *) exit 2 ;; esac
local_state=$(python3 -EsB "$root/paths.py")
dest=$(machine bb nativeState)
proof=$(machine bb proof)
local_proof=$(machine local proof)
tc=tools/.rustup/toolchains/1.100.1-x86_64-unknown-linux-gnu
[[ "$dest" == /* && "$dest" != */../* && "$dest" != / && "$dest" != */.. ]]
[[ -d "$local_state/forge-import" && ! -L "$local_state/forge-import" ]]
exec 8>"$local_state/.lock"
flock -n 8
systemd-run --user --quiet --wait --pipe --collect \
    -p CPUQuota=200% -p MemoryMax=4G -p MemorySwapMax=0 -p Nice=15 -p RuntimeMaxSec=480 \
    bwrap --die-with-parent --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib \
    --symlink usr/lib64 /lib64 --ro-bind /etc /etc --ro-bind /sys /sys \
    --bind "$local_state/forge-import" "$dest" --ro-bind "$root" /adapter \
    --ro-bind "$local_proof/$tc" "$proof/$tc" \
    --dev /dev --proc /proc --tmpfs /tmp --unshare-net --chdir "$dest" \
    -- /usr/bin/python3 -EsB /adapter/vm_replay.py "$1" "$proof/$tc/bin"
