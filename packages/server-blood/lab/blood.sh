#!/usr/bin/env bash
# Whole-server Blood checks on this machine. For tests use dev.sh test.
#
#   lab/blood.sh [--off] check|lint|codegen [TARGET...]
#
# check    types of the whole workspace, tests included
# lint     same, packaging refuses any "warning lint", advice is fine
# codegen  server.main through code generation without linking. Finds ownership
#          errors that check does not see, so run it before calling a set done.
# --off    the sources of a release without Account, which is what ships
#
# Runs at once take free slots by themselves. OC_BLOOD_SLOT names one.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
mode=on
if [[ ${1:-} == --off ]]; then mode=off; shift; fi
verb=${1:-}
case $verb in check|lint|codegen) shift ;; *) sed -n '2,13s/^# \{0,1\}//p' "$0" >&2; exit 2 ;; esac
[[ $verb != codegen || $# == 0 ]] || { echo 'codegen always covers all of server.main' >&2; exit 2; }
kit=${OC_BLOOD_KIT:-$HOME/.local/share/openchamber-build/linux-x64-v4}
blood=${BLOOD:-$HOME/.local/opt/blood-0.0.30/blood}
[[ -x $blood && -d $kit/blood/pkgs ]] || { echo 'Run lab/setup.sh first' >&2; exit 69; }
[[ ! -d $HOME/.local/opt/bun-1.4.5 ]] || export PATH="$HOME/.local/opt/bun-1.4.5:$PATH"
root=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber
export BLOOD_CACHE_DIR=$root/blood-cache BLOOD_THREADS=${BLOOD_THREADS:-3} BLOOD_STD_SNAPSHOT=0
pkgs=$BLOOD_CACHE_DIR/v1/pkgs
mkdir -p "$pkgs" "$root/lab" /tmp/opencode
source stores.sh
take_slot() { slot=$1; exec 8>"$root/lab/$mode-$slot.lock"; flock -n 8 && touch "$root/lab/$mode-$slot.lock"; }
if [[ -n ${OC_BLOOD_SLOT:-} ]]; then
  take_slot "$OC_BLOOD_SLOT" || { echo "This slot is busy. Leave OC_BLOOD_SLOT empty to get a free one." >&2; exit 1; }
else
  until take_slot default || take_slot auto-2 || take_slot auto-3 || take_slot auto-4; do sleep 1; done
fi
store=$root/lab/$mode-$slot
# dev.sh shares this cache: take its lock and publish whole entries.
(
  flock 9
  for entry in "$kit"/blood/pkgs/{,.}[!.]*; do
    [[ -e $entry && ! -e $pkgs/${entry##*/} ]] || continue
    temp=$(mktemp -d "$pkgs/.seed.XXXXXXXX")
    cp -R "$entry" "$temp/"
    mv -T "$temp/${entry##*/}" "$pkgs/${entry##*/}"
    rmdir "$temp"
  done
) 9<"$pkgs"
# Blood refuses a store that belongs to another source path. The checkout and the
# staged copy have one each, and the copy keeps its name.
stage=$root/lab/src-$mode-$slot
rm -rf "$stage"
mkdir -p "$stage"
if [[ $mode == off ]]; then bash distribution/sources.sh "$stage" standalone; else bash distribution/sources.sh "$stage" account; fi
cp workspace.blood package.lock "$stage/"
rc=0
if [[ $verb != lint && $# == 0 ]]; then
  # Packaging refuses these before it compiles anything.
  cmp package.lock domains/package.lock || rc=1
  bash isolated.sh bun --no-install "$PWD/distribution/route-ids.mjs" "$stage/server" || rc=1
  bash distribution/host-paths.sh || rc=1
  if [[ $rc != 0 ]]; then echo 'FAILED step: package.lock, route-ids.mjs or host-paths.sh' >&2; [[ $verb == check ]] || exit 1; fi
fi
if [[ $mode == off || $verb == codegen ]]; then cd "$stage"; else
  tree=$(printf '%s' "$(pwd -P)" | sha256sum | cut -c1-16)
  oc_store_tree "$root" "$tree" "$(pwd -P)"
  store+=-$tree
fi
mkdir -p "$store"
if [[ $verb == codegen ]]; then set -- build server.main --dev --emit ir -o "$stage/server.ir"
elif [[ $verb == lint && $# == 0 ]]; then set -- lint server
else set -- "$verb" "$@"; fi
"$blood" --db "$store" "$@" || rc=$?
exit "$rc"
