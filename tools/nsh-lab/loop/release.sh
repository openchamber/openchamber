#!/bin/bash
# release.sh [COMMIT]: one web package with the engine's shipped profile (opt-level z, fat LTO), for `loop pair --timing --release` and
# `--engine release`. The lab's owner starts it by hand. Without COMMIT it takes the
# newest base once its turn has come.
# Everything it compiles is in ~/oc-workers/nsh-release; nothing goes into the cache of the landings.
set -euo pipefail
commit=${1:-newest} home=$HOME L=$HOME/oc-workers/nsh-land X=$HOME/oc-workers/nsh-release
[[ $commit =~ ^([0-9a-f]{40}|newest)$ ]] || { echo "Expected a full commit id" >&2; exit 64; }
export XDG_RUNTIME_DIR=/run/user/$UID
# Asked again once its turn has come: the line can be long.
free=$(($(df --output=avail -B1 "$HOME" | tail -1) >> 30))
((free >= 64)) || { echo "No release engine now: $free GiB of the disk are free, and it starts with 64" >&2; exit 75; }
if [[ ${2:-} != inside ]]; then
  mkdir -p "$X"; exec 9>"$X/lock"; flock -n 9 || { echo "One runs already"; exit 75; }
  # A run that was killed between its last two steps.
  [[ -e $X/package || ! -e $X/package.before ]] || mv -T "$X/package.before" "$X/package"
  exec systemd-run --user --quiet --wait --pipe --collect --unit=nsh-release-build --slice=nshbuilds.slice -p CPUWeight=30 -p CPUAccounting=yes \
    python3 -B -c '
import subprocess, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import worker
worker.line.enter("release", worker.Place(Path(sys.argv[2]), "release"), ["nsh-release-build"], disk=worker.LAYER)
sys.exit(subprocess.run(sys.argv[3:]).returncode)' "$HOME/oc-workers/nsh-loop/kit" "$X" bash "$(realpath "$0")" "$commit" inside
fi
[[ $commit != newest ]] || commit=$(cat "$HOME/oc-workers/nsh-loop/tips/current")
echo "Building $commit"
cgroup=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)
cpu() { awk '$1=="usage_usec"{printf "%.1f", $2/6e7}' "$cgroup/cpu.stat"; }
at() { echo "$(date +%T) $1: $(cpu) CPU min so far, $((SECONDS/60)) min"; }
verb=guest; . "$L/env.sh"  # Brings a HOME of its own.
unset OPENCHAMBER_NSH_IN_PARTS OPENCHAMBER_NSH_ONE_TREE NSH_LOOP_PROFILE
export NSH_COMPILER_REQUIRED=1 OPENCHAMBER_NSH_UNCOMPRESSED=1 CARGO_BUILD_BUILD_DIR=$X/build CARGO_TARGET_DIR=$X/target TMPDIR=$X/tmp CARGO_BUILD_JOBS=12
# The page has no Ghostty. The library in the queue's home may be another one than an older landing pins, which stops its build.
export OPENCHAMBER_GHOSTTY_DIR=$X/no-ghostty
rm -rf "$TMPDIR" "$X/source"; mkdir -p "$TMPDIR" "$X/source" "$X/repo" "$X/logs"
git -C "$L/repo" archive "$commit" | tar x -C "$X/source"
rsync -rlpc --delete --exclude node_modules --exclude /packages/nsh/.nsh "$X/source/" "$X/repo/"; rm -rf "$X/source"
part=$X/part; rm -rf "$part"; mkdir "$part"
# The queue's package of the same landing, to play beside it. Now, before its base can go.
HOME=$home python3 -B -c '
import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import worker
sys.exit(not worker.landed_package(sys.argv[2], Path(sys.argv[3])))' "$home/oc-workers/nsh-loop/kit" "$commit" "$part/queue" || echo "The queue's package of this landing is gone"
cd "$X/repo"
python3 -B -c 'import json, runpy, sys; from pathlib import Path; print(json.dumps(runpy.run_path(sys.argv[1])["rust_files"](Path(sys.argv[2]))))' "$L/build" "$PWD" > "$TMPDIR/rust.json"
at start
bun install --frozen-lockfile --ignore-scripts > "$X/logs/install.log" 2>&1
(bun run --cwd packages/sdk build && bun run --cwd packages/account-core build) > "$X/logs/packages.log" 2>&1
cd packages/nsh
# `nsh` makes these from nsh-rust.lock, and only when they are missing.
rm -f .nsh/rust/Cargo.lock .nsh/rust-describe/Cargo.lock
./scripts/nsh --version > "$X/logs/prepare.log" 2>&1
at prepared
touch "$TMPDIR/before"
./scripts/nsh package --target web --out "$TMPDIR/out" > "$X/logs/package.log" 2>&1 || { tail -40 "$X/logs/package.log"; exit 1; }
at packaged
site="$TMPDIR/out/OpenChamber NSH Test" engine=.nsh/rust-describe/web-runtime/nsh-browser.wasm
[[ $engine -nt $TMPDIR/before ]] || { echo "The engine is older than the package"; exit 1; }
find "$site" -name '*.wasm*' -printf '%s %P\n' | sort -rn | head
source <(git -C "$L/repo" show "$commit:tools/nsh-lab/land/worker.sh" | sed -n '/^stitch_fetch() {/,/^}/p;/^assets_of() {/,/^}/p')
stitch_fetch "$site"
find "$site" -type f \( -name '*.br' -o -name '*.gz' \) -delete
zstd -q -3 -T2 "$engine" -o "$part/engine.wasm.zst"
cp "$TMPDIR/rust.json" .nsh/rust-describe/description.json "$part/"
assets_of "$site" > "$part/assets.json"
mv "$site" "$part/timed"
echo "$commit" > "$part/commit"
# Renamed before anything is deleted: whoever copies one finds all of it or notices.
rm -rf "$X/package.old"
[[ ! -e $X/package.before ]] || mv -T "$X/package.before" "$X/package.old"
[[ ! -e $X/package ]] || mv -T "$X/package" "$X/package.before"
mv -T "$part" "$X/package"; rm -rf "$X/package.old" "$TMPDIR"
at kept; du -sh "$X"/*
