#!/usr/bin/env bash
set -euo pipefail
server=$(realpath -e "${1:?Pass the ordinary Blood binary}")
lib=$(dirname "$server")/lib
kit=${OC_BLOOD_KIT:-$HOME/.local/share/openchamber-build/linux-x64-v3}/sysroot/usr/lib/x86_64-linux-gnu
exec timeout 60 bwrap --die-with-parent --unshare-all --clearenv \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind "$server" /native/server --ro-bind "$lib" "$lib" --ro-bind "$kit" "$kit" \
  --ro-bind "$(realpath "$(dirname "$0")")" /test --dev /dev --proc /proc \
  --tmpfs /tmp --dir /tmp/opencode --dir /tmp/home --setenv HOME /tmp/home \
  --setenv PATH /usr/bin:/bin --chdir /tmp/opencode node /test/check.mjs
