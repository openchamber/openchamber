#!/bin/bash
# up.sh <name>     a new empty stand: ~/one-server/<name>, its network and the service one-server-<name>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P); root=$HOME/one-server/$1
systemctl --user stop "one-server-$1" 2>/dev/null || true
mkdir -p "$root"/{home,far,tmp,npm,work,registry}; cp -al "$HOME/one-server/reg/." "$root/registry/" 2>/dev/null || true
systemd-run --user --collect --quiet --unit="one-server-$1" -p CPUWeight=1000 --working-directory="$here" --setenv=HOME="$HOME" "$here/enter.sh" "$1" "$(command -v bun)" world.ts "$root"
until [[ -s $root/world.json ]]; do sleep 0.2; done; sleep 0.5
