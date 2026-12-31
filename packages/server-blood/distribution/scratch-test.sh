#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
testdir=$(mktemp -d /tmp/opencode/oc-scratch-test.XXXXXXXX)
trap 'rm -rf -- "$testdir"' EXIT
mkdir "$testdir"/{inputs,src}
echo original > "$testdir/inputs/file"
for code in 0 17; do
  status=0
  bash -euc '
    source scratch.sh
    oc_scratch oc-test
    echo "$oc_root" > "$1/root"
    ln -s "$1/inputs" "$oc_root/shared"
    oc_finish --run bash -ec '\''test -f "$OC_STAGE/shared/file"; exit "$1"'\'' _ "$2"
  ' _ "$testdir" "$code" || status=$?
  [[ $status == "$code" && ! -e $(<"$testdir/root") && -f $testdir/inputs/file ]]
  status=0
  bash with-stage.sh "$testdir/src" "$testdir/inputs" bash -ec '
    test "$(cat /inputs/file)" = original
    if touch /inputs/new 2>/dev/null || touch /src/new 2>/dev/null; then exit 99; fi
    touch /work/build /tmp/opencode/cache /output/proof
    exit "$1"
  ' _ "$code" 2>"$testdir/log" || status=$?
  cat "$testdir/log"
  out=$(sed -n 's/^Output: //p' "$testdir/log")
  [[ $out =~ ^/tmp/opencode/oc-output\.[A-Za-z0-9]{8}$ && $status == "$code" && -f $out/proof ]]
  rm "$out/proof"
  rmdir "$out"
done
status=0
bash with-stage.sh "$testdir/src" "$testdir/inputs" bash -c 'exit 19' 2>"$testdir/log" || status=$?
out=$(sed -n 's/^Output: //p' "$testdir/log")
[[ $out =~ ^/tmp/opencode/oc-output\.[A-Za-z0-9]{8}$ && $status == 19 && ! -e $out ]]
kept=$(bash -euc 'source scratch.sh; oc_scratch oc-test; oc_finish --keep')
[[ $kept =~ ^/tmp/opencode/oc-test\.[A-Za-z0-9]{8}$ && -d $kept ]]
rmdir "$kept"
echo 'Scratch cleanup, retained output and read-only inputs passed'
