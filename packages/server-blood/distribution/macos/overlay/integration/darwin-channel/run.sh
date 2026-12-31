#!/bin/bash
# Needs only a C compiler. No network, Blood, Bun or privileges. On macOS use
# a disposable VM with Command Line Tools and an unprivileged user.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
base=/tmp; modes=(-DOC_PACKETS "-DOC_PACKET_STREAM")
if [[ $(uname -s) == Darwin ]]; then base=/private/tmp; modes=(-DOC_PACKETS); fi
work=$(mktemp -d "$base/oc-channel.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
failed=0
# Every program runs, so that one failure does not hide the next.
step() {
  local rc=0
  (cd "$work" && "./$1") || rc=$?
  echo "$1 rc=$rc"
  [[ $failed != 0 ]] || failed=$rc
}
here=integration/darwin-channel core=integration/core-native/native
for mode in "${modes[@]}"; do
  cc=(clang -std=gnu11 -O2 -Wall -Wextra -I "$here" "$mode")
  "${cc[@]}" -Werror "$here/check.c" -o "$work/check"
  "${cc[@]}" "$here/joint.c" server/{delivery,prompt_channel,core_channel}.c domains/ocunlockedsource/client.c \
    integration/isolation-source/ocisolation/client.c "$core"/{linux,wake,runtime}.c -o "$work/joint"
  "${cc[@]}" "$here/member.c" domains/ocsessionmembership/reader.c "$core/linux.c" -lsqlite3 -o "$work/member"
  echo "$mode"
  rm -f "$work"/runtime.db*
  for name in check joint member; do step "$name"; done
done
[[ $failed == 0 ]] || exit "$failed"
echo "$(uname -sm): channels passed"
