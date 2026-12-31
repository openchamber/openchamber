#!/usr/bin/env bash
# Exercise installed packages in place. Never modify a shared release.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
old=$(realpath -e "${1:?previous installation root}")
new=$(realpath -e "${2:?candidate installation root}")
[[ $(uname -sm) == 'Linux x86_64' && $# == 2 ]]
stage=$(mktemp -d /tmp/opencode/oc-pack.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
export PATH="/usr/bin:/bin:$(dirname "$(command -v bun)")"
unset LD_PRELOAD LD_LIBRARY_PATH NODE_OPTIONS
for slot in "$old" "$new"; do
  (cd "$slot" && sha256sum --strict --quiet -c SHA256SUMS ui-server.sha256)
  sha256sum "$slot/libexec/server"
done
if cmp -s "$old/libexec/server" "$new/libexec/server"; then exit 2; fi
cd "$here/../.."
bwrap --bind / / --dev /dev --unshare-net --unshare-pid --proc /proc \
  --ro-bind "$old" "$stage/previous" --ro-bind "$new" "$stage/candidate" \
  --ro-bind "$new" "$stage/incomplete" --tmpfs "$stage/incomplete/lib" \
  bash isolated.sh node "$here/check.mjs" "$stage"
if [[ -n ${OC_VSIX:-} ]]; then
  archive=$(realpath -e "$OC_VSIX")
  unzip -q "$archive" -d "$stage"
  for mode in --offline --connected; do
    unshare -Urn bash isolated.sh node "$here/activate.mjs" "$stage/extension" "$mode"
  done
fi
if [[ ${OC_PACK_GUI:-0} == 1 ]]; then
  bash isolated.sh node "$here/gui.mjs" "${archive:-}" "${OC_CODE_DIR:-}" "${OC_DESKTOP_DIR:-../electron/dist/linux-unpacked}"
fi
