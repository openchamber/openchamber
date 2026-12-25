#!/bin/bash
# Build the test helper and chunk_gates from the same offline NSH source kit as live_bundle. A third argument names only one of them.
set -euo pipefail
engine=${1:?Pass the directory containing the NSH workspace Cargo.lock}
dest=${2:?Pass the loop tools directory}
only=${3:-}
[[ -z $only || -f $(dirname "$0")/$only.rs ]] || { echo "No tool $only" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
echo "7727806ca4b7068fa8762efe2b30a6e4bde9986e142aee5b8ae6e138138eb031  $engine/Cargo.lock" | sha256sum -c
# Beside the tools and not in them, because that folder is copied to the second machine.
work=$(mktemp -d "$(dirname "$dest")/.test-build.XXXXXX")
trap 'rm -rf "$work"' EXIT
rsync -a --exclude target "$engine/" "$work/engine/"
cd "$work/engine"
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64 CARGO_PROFILE_RELEASE_DEBUG=0
export CARGO_TARGET_DIR="$work/target" CARGO_INCREMENTAL=0
for tool in nsh-testing/test_bundle nsh-bundler/chunk_gates; do
  crate=${tool%/*} name=${tool#*/}
  [[ -z $only || $only == "$name" ]] || continue
  mkdir -p "crates/$crate/examples"
  cp "$here/$name.rs" "crates/$crate/examples/"
  cargo build --release --offline --locked -j "${JOBS:-12}" -p "$crate" --features bundle --example "$name"
  mv "$CARGO_TARGET_DIR/release/examples/$name" "$dest/$name"
done
