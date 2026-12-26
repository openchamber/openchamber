#!/bin/sh
set -eu
: "${BENCH_REPO:?Set BENCH_REPO to an isolated checkout for instrumentation}"
: "${BENCH_ROOT:?Set BENCH_ROOT to an absolute scratch directory}"
harness=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
cd "$BENCH_REPO"
repo=$(pwd -P)
case "$BENCH_ROOT" in /*) ;; *) echo 'BENCH_ROOT must be absolute' >&2; exit 1 ;; esac
if [ "$repo" = "$(cd "$harness/../../../../.." && pwd -P)" ]; then
  echo 'Build the benchmark in a separate checkout' >&2
  exit 1
fi
space() { df -Pk /System/Volumes/Data | awk 'NR == 2 { print "Free KiB:", $4; if ($4 < 41943040) exit 1 }'; }
space
mkdir -p "$BENCH_ROOT"
if git apply --check "$harness/isolated-probes.patch"; then
  git apply "$harness/isolated-probes.patch"
else
  git apply --check --reverse "$harness/isolated-probes.patch"
fi
cp "$harness/electron-entry.mjs" packages/electron/strict-bench-entry.mjs
bun install --frozen-lockfile
bun run build:web
if [ ! -e packages/electron/resources/web-dist ]; then
  ln -s ../../web/dist packages/electron/resources/web-dist
fi
space
if [ -f packages/nsh/scripts/nsh-compiler.sh ]; then
  sh packages/nsh/scripts/setup.sh
  bash "$harness/../../../scripts/nsh-compiler-cli.sh" packages/nsh
  export NSH_COMPILER_REQUIRED=1
fi
(cd packages/nsh && ./scripts/nsh package --target macos --id dev.openchamber.nsh.strict-benchmark --name NSHStrict .)
space
/usr/bin/swiftc "$harness/window-state.swift" -o "$BENCH_ROOT/window-state"
