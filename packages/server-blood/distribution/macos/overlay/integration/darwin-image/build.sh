#!/bin/bash
# Build, sign and pin the native workflow host for the macOS server.
# Usage: BLOOD=/path/to/blood bash integration/darwin-image/build.sh "$stage"
# Run from packages/server-blood before compiling server.main. $stage/server
# must be the server source that compile will read.
set -euo pipefail
umask 077
[[ $(uname -sm) == 'Darwin arm64' && $# == 1 ]]
here=$(cd "$(dirname "$0")" && pwd -P)
stage=$(cd "$1" && pwd -P)
[[ -d $stage/server && ! -e $stage/oc-workflow-vm && ! -L $stage/oc-workflow-vm ]]
[[ ! -e $stage/oc-workflow-engine && ! -L $stage/oc-workflow-engine ]]
export MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET:-15.0}
go -C integration/mac-deps test -count=1 -run 'Test(Image|Supervisor)' .
bash "$here/../native-workflow-host/build.sh" "$stage"
codesign -s - -f -i oc-workflow-vm -o runtime,hard,kill "$stage/oc-workflow-vm"
./mac-deps workflow "$stage"
# The installed set through the server's own launcher, sandbox included.
# Quoted includes search their own directory first, so compile beside the pin.
work=$(mktemp -d "$stage/wf.XXXXXXXX")
trap 'rm -rf "$work" "$stage/wf-probe"' EXIT
cp server/{automation_vm.c,darwin_code.h} "$stage/server/automation_digest.h" "$work/"
clang -std=gnu11 -Wall -Wextra -Werror "$work/automation_vm.c" \
  integration/native-workflow-host/probe.c -o "$stage/wf-probe"
# The launcher hides the image's exit status, so every frame first goes to the
# image alone. Its sandbox and watchdog are the same there. The codes are
# listed in DOCUMENTATION.md, 101 is a Blood trap.
frame() {
  local way=$1 name=$2 input=$3 want=$4 rc=0
  shift 4
  printf '%s' "$input" > "$work/in"
  env -i HOME=/nonexistent PATH=/nonexistent "$@" < "$work/in" > "$work/out" 2> "$work/err" || rc=$?
  if [[ $rc == 0 ]] && grep -q -- "$want" "$work/out"; then
    echo "workflow $way $name rc=0"
    return 0
  fi
  echo "FAIL workflow $way $name rc=$rc stdout: $(head -c 300 "$work/out")"
  head -c 2000 "$work/err"
  return 1
}
compiled='{"op":"check","script":"export const meta={name:\"probe\",description:\"Probe\"};return 1"}'
engine='{"op":"check","script":"}"}'
failed=0
for way in image launcher; do
  if [[ $way == image ]]; then run=$stage/oc-workflow-vm; else run=$stage/wf-probe; fi
  frame "$way" compile "$compiled" '"kind":"compiled"' "$run" || failed=1
  frame "$way" engine "$engine" 'requires the isolated JavaScript engine' "$run" || failed=1
done
[[ $failed == 0 ]]
shasum -a 256 "$stage/oc-workflow-vm" "$stage/server/automation_digest.h"
