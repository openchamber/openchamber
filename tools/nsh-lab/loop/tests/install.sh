#!/bin/bash
# Build the test helper from the same offline NSH source kit as live_bundle.
set -euo pipefail
engine=${1:?Pass the directory containing the NSH workspace Cargo.lock}
dest=${2:?Pass the loop tools directory}
here=$(cd "$(dirname "$0")" && pwd)
echo "7727806ca4b7068fa8762efe2b30a6e4bde9986e142aee5b8ae6e138138eb031  $engine/Cargo.lock" | sha256sum -c
work=$(mktemp -d "$dest/.test-build.XXXXXX")
trap 'rm -rf "$work"' EXIT
rsync -a --exclude target "$engine/" "$work/engine/"
cd "$work/engine"
mkdir -p crates/nsh-testing/examples
cp "$here/test_bundle.rs" crates/nsh-testing/examples/
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64 CARGO_PROFILE_RELEASE_DEBUG=0
export CARGO_TARGET_DIR="$work/target" CARGO_INCREMENTAL=0
cargo build --release --offline --locked -j 12 -p nsh-testing --features bundle --example test_bundle
mv "$CARGO_TARGET_DIR/release/examples/test_bundle" "$dest/test_bundle"
