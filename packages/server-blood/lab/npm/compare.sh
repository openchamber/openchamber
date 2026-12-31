#!/usr/bin/env bash
# compare.sh WORK [PATH...]: run the tests of the 2.12.1 baseline against its own build and against our package.
# PATH limits the run, for example server/lib/git. What differs is then checked against the tests of main.
# Needs modules.sh and both references. A full run takes about half an hour.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
work=$(cd "${1:?work directory}" && pwd -P); shift
ours=$work/inst/node_modules/@openchamber/web
mkdir -p "$work/results"; rm -f "$work"/results/*
suite() { # NAME [PATH...]: loopback only, empty environment
  local name=$1; shift
  local build=$work/run/$name/packages/web/build home=$work/run/$name/home
  mkdir -p "$home/tmp"
  (cd "$build" && env -i HOME="$home" TMPDIR="$home/tmp" PATH="${OC_TEST_PATH:-/usr/bin:/bin}" LANG=C.UTF-8 GIT_CONFIG_NOSYSTEM=1 \
    unshare -Urnfp --mount-proc bash -c 'ip link set lo up; exec "$@"' run \
    /usr/bin/node "$(realpath ../node_modules/vitest)/vitest.mjs" run --config vitest.config.mjs --no-color \
    --reporter=json --outputFile="$work/results/$name.json" "$@") > "$work/results/$name.log" 2>&1 || :
  [[ -s $work/results/$name.json ]] || { tail -20 "$work/results/$name.log"; exit 1; }
}
/usr/bin/node "$here/layout.mjs" "$work" base base "$work/base/packages/web"
/usr/bin/node "$here/layout.mjs" "$work" ours base "$ours"
suite base "$@"
suite ours "$@"
mapfile -t files < <(/usr/bin/node "$here/report.mjs" "$work" --files)
if (( ${#files[@]} )); then
  /usr/bin/node "$here/layout.mjs" "$work" main main "$work/main/packages/web"
  /usr/bin/node "$here/layout.mjs" "$work" ours-main main "$ours"
  suite main "${files[@]}"
  suite ours-main "${files[@]}"
fi
/usr/bin/node "$here/report.mjs" "$work"
