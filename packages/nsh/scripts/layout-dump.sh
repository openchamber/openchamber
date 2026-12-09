#!/bin/sh
# Dumps the layout tree of a unit's harness fixture as JSON (tools/layout-dump).
#
#   packages/nsh/scripts/layout-dump.sh <unit> [light|dark] [--oc] [--width N --height N] > nsh.light.layout.json
#
# Compiles the harness with the pinned nsh, then runs the dump tool. The tool
# builds in a Cargo target of its own ($OPENCHAMBER_NSH_HOME/target-tools),
# shared by every worktree: built in the app's shared target, its crates
# replaced artifacts the app's runner and hosts use, and both rebuilt for
# minutes after every dump. Its first build on a machine compiles NSH's crates
# once; later builds, from any worktree, compile only the tool and
# openchamber-native.
set -eu

here="$(cd "$(dirname "$0")/.." && pwd)"
unit="${1:?usage: layout-dump.sh <unit> [light|dark]}"
scheme="${2:-light}"
shift $(( $# < 2 ? $# : 2 ))
home="${OPENCHAMBER_NSH_HOME:-$HOME/.openchamber-nsh}"
tools_target="${OPENCHAMBER_NSH_TOOLS_TARGET:-$home/target-tools}"

out="$here/.nsh/layout-dump"
"$here/scripts/nsh" build "$here/harness/Harness.tsx" --out "$out" >&2
bytecode="$out/bundle.nshc"
if [ ! -f "$bytecode" ]; then
  echo "layout-dump.sh: nsh build wrote no $bytecode" >&2
  exit 1
fi
CARGO_TARGET_DIR="$tools_target" cargo run --quiet --manifest-path "$here/tools/layout-dump/Cargo.toml" -- "$bytecode" "$unit" --scheme "$scheme" "$@"
