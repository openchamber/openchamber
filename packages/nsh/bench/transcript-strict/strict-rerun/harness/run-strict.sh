#!/bin/sh
set -eu
root="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
variant="$1"
mode="$2"
export BENCH_FIRST_PAIR="$3"
export BENCH_PAIRS="$4"
export BENCH_DEADLINE_EPOCH="$5"
export BENCH_ROOT="$root/acceptance"
export BENCH_REPO="$root/build"
export BENCH_OPENCODE_BIN="$HOME/.opencode/bin/opencode"
export BENCH_NSH_APP="$root/$variant/NSHStrict.app"
export BENCH_UNATTENDED=1
jq -e '.messages == 910 and .parts == 1214 and .streamCharacters == 6973' \
    "$BENCH_ROOT/recording/meta.json" >/dev/null
test -x "$BENCH_NSH_APP/Contents/MacOS/NSHStrict"
exec /usr/bin/env -i HOME="$HOME" USER="$USER" PATH="$PATH" TMPDIR="$TMPDIR" \
    BENCH_FIRST_PAIR="$BENCH_FIRST_PAIR" BENCH_PAIRS="$BENCH_PAIRS" \
    BENCH_DEADLINE_EPOCH="$BENCH_DEADLINE_EPOCH" BENCH_ROOT="$BENCH_ROOT" \
    BENCH_REPO="$BENCH_REPO" BENCH_OPENCODE_BIN="$BENCH_OPENCODE_BIN" \
    BENCH_NSH_APP="$BENCH_NSH_APP" BENCH_UNATTENDED="$BENCH_UNATTENDED" \
    node "$root/strict-harness/series.mjs" "$mode"
