#!/bin/bash
# enter.sh <name> command...   runs a command as you in the network of the stand, which holds only this computer.
# An ordinary user, so folders closed to you stay closed.
set -euo pipefail
ns=oneserver-$1; shift
if ! sudo ip netns list | grep -q "^$ns\b"; then sudo ip netns add "$ns"; sudo ip netns exec "$ns" ip link set lo up; fi
exec sudo --preserve-env ip netns exec "$ns" setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups env HOME="$HOME" "$@"
