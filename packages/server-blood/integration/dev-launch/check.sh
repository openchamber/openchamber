#!/usr/bin/env bash
# check.sh PACKAGE [CHECKOUT|--server-only|--review]: `bun run dev` with a prebuilt Blood server.
# PACKAGE is an unpacked Linux package. Sources come from this tree, installed
# dependencies from CHECKOUT when this tree has none. OC_NODE picks the
# launcher's runtime. About 3 minutes on one CPU.
set -euo pipefail
umask 077
here=$(realpath "$(dirname "$0")")
root=$(realpath "$here/../../../..")
package=$(realpath -e "${1:?unpacked Linux package}")
bun=$(realpath "$(command -v bun)")
node=$(realpath "$(command -v "${OC_NODE:-node}")")
mounts=()
args=()
runner=/tmp/tools/bun
workspaces=()
if [[ ${2:-} == --server-only || ${2:-} == --review ]]; then
  args=(--server-only)
  if [[ $2 == --review ]]; then args+=(--review); fi
  runner=/tmp/tools/node
else
  deps=$(realpath -e "${2:-$root}")
  workspaces=(ui sdk account-core)
  mounts+=(--ro-bind "$deps/node_modules" /repo/node_modules)
fi
for name in "${workspaces[@]}"; do
  for entry in "$root/packages/$name"/*; do
    case "$name/${entry##*/}" in */node_modules) ;; *) mounts+=(--ro-bind "$entry" "/repo/packages/$name/${entry##*/}") ;; esac
  done
  modules=packages/$name/node_modules
  for entry in "$deps/$modules"/* "$deps/$modules/.bin"; do
    [[ -e $entry && ${entry##*/} != @openchamber ]] || continue
    if [[ -L $entry ]]; then mounts+=(--symlink "$(readlink "$entry")" "/repo/$modules/${entry##*/}"); else mounts+=(--ro-bind "$entry" "/repo/$modules/${entry##*/}"); fi
  done
  mounts+=(--symlink ../../../sdk "/repo/$modules/@openchamber/sdk" --symlink ../../../account-core "/repo/$modules/@openchamber/account-core")
done
exec timeout -k 5 "${OC_LIMIT:-600}" bwrap --die-with-parent --unshare-all --new-session --clearenv \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --dev /dev --proc /proc \
  --dir /etc --tmpfs /tmp --dir /tmp/home --dir /tmp/opencode --dir /tmp/tools \
  --ro-bind "$bun" /tmp/tools/bun --ro-bind "$node" /tmp/tools/node --ro-bind "$package" /tmp/opencode/package \
  --tmpfs /repo --ro-bind "$root/package.json" /repo/package.json \
  "${mounts[@]}" --ro-bind "$root/scripts" /repo/scripts --ro-bind "$here" /check \
  --setenv PATH /tmp/tools:/usr/bin:/bin --setenv HOME /tmp/home --chdir /repo "$runner" /check/check.mjs "${args[@]}"
