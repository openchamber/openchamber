#!/bin/bash
# Build the programs with NSH's JSX compiler for the compiler patches of this checkout, on the build server: compiler.sh [TOOLS NSH]
#   TOOLS  the loop's tools folder: gets compiler-REVISION/{live_bundle,test_bundle,chunk_gates}
#   NSH    the folder of the released CLI: the new CLI goes beside it, into NSH-REVISION
# Give other folders for a trial that nobody else sees.
set -euo pipefail
own=$(realpath "$0") lane=$HOME/oc-workers/nsh-proof
tools=$(realpath "${1:-$HOME/oc-workers/nsh-loop/tools}") cli=$(realpath "${2:-$HOME/oc-workers/nsh-land/cache/nsh/nsh-0.9.0}")
engine=$lane/jobs/live-stand-helper/engine
lab=$(cd "$(dirname "$own")/.." && pwd)
package=$(cd "$lab/../../packages/nsh" && pwd)
patches=$package/patches/nsh-compiler
revision=$(sh "$package/scripts/nsh-compiler.sh" --revision)
[[ -n $revision ]] || { echo "patches/nsh-compiler/series is empty: the released programs are right"; exit; }
sources=("$lab/bootstrap/minute-loop/live_bundle.rs" "$lab/loop/tests/test_bundle.rs" "$lab/loop/tests/chunk_gates.rs")
stamp=$(cat "${sources[@]}" | sha256sum | cut -c1-64)
new=$tools/compiler-$revision
if [[ -x $cli-$revision/bin/nsh && $(cat "$new/SOURCES" 2>/dev/null) == "$stamp" ]]; then echo "Compiler $revision is there already"; exit; fi
export XDG_RUNTIME_DIR=/run/user/$UID
if [[ ${3:-} != inside ]]; then
  exec systemd-run --user --quiet --wait --pipe --collect --unit=nsh-compiler-build --slice=nshbuilds.slice -p CPUWeight=30 \
    python3 -B -c '
import subprocess, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import worker
worker.line.enter("seal", worker.Place(Path(sys.argv[2]), "compiler"), ["nsh-compiler-build"], disk=worker.LAYER)
sys.exit(subprocess.run(sys.argv[3:]).returncode)' "$HOME/oc-workers/nsh-loop/kit" "$HOME/oc-workers" bash "$own" "$tools" "$cli" inside
fi
# The queue's own store of crates lacks some that the CLI needs.
export PATH="$lane/tools/.rustup/toolchains/1.100.1-x86_64-unknown-linux-gnu/bin:$PATH" CARGO_HOME=$HOME/.cargo
echo "7727806ca4b7068fa8762efe2b30a6e4bde9986e142aee5b8ae6e138138eb031  $engine/Cargo.lock" | sha256sum -c
# Beside the tools and not in them, because that folder is copied to the second machine.
work=$(mktemp -d "$(dirname "$tools")/.compiler-build.XXXXXX")
trap 'rm -rf "$work"' EXIT
rsync -a --exclude target "$engine/" "$work/engine/"
cd "$work/engine"
# NSH takes QuickJS from crates.io. A patch for it needs the sources here, in a folder that is no member of the workspace.
if grep -qs '^+++ b/crates/quickjs-jit-sys/' "$patches"/*.patch; then
  cp -R "$CARGO_HOME"/registry/src/*/quickjs-jit-sys-0.14.2 crates/quickjs-jit-sys
  chmod -R u+w crates/quickjs-jit-sys
  python3 - <<'PY'
from pathlib import Path
def edit(path, old, new):
    text = Path(path).read_text()
    assert text.count(old) == 1, (path, old)
    Path(path).write_text(text.replace(old, new))
edit("Cargo.toml", 'exclude = ["crates/gpui"]', 'exclude = ["crates/gpui", "crates/quickjs-jit-sys"]')
edit("Cargo.toml", "[patch.crates-io]\n", '[patch.crates-io]\nquickjs-jit-sys = { path = "crates/quickjs-jit-sys" }\n')
edit("Cargo.lock", 'name = "quickjs-jit-sys"\nversion = "0.14.2"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n'
     'checksum = "44983d24261238e3db9f543729c1ec806dc199f7dd360560699498608ff7cfb8"\n', 'name = "quickjs-jit-sys"\nversion = "0.14.2"\n')
PY
fi
# Git skips in silence what lies outside the repository around it, so it must not find one.
export GIT_CEILING_DIRECTORIES=$work
while read -r patch only || [[ -n $patch ]]; do
  [[ -n $patch ]] || continue
  part=(${only:+"--include=$only"})
  # It also takes a path that names nothing.
  [[ -n $(git apply --numstat "${part[@]}" "$patches/$patch") ]] || { echo "$patch changes nothing${only:+ in $only}" >&2; exit 1; }
  # Two lines around a change are enough: an engine patch follows others of its list, which are not here.
  git apply -C2 --whitespace=nowarn "${part[@]}" "$patches/$patch" || { echo "$patch does not apply" >&2; exit 1; }
  echo "applied $patch${only:+, only $only}"
done < "$patches/series"
export CARGO_TARGET_DIR="$work/target" CARGO_INCREMENTAL=0 CARGO_PROFILE_RELEASE_DEBUG=0
build=(--offline --locked -j "${JOBS:-12}")
cargo test "${build[@]}" -p nsh-bundler --features bundle --lib
mkdir -p crates/nsh-{bundler,testing}/examples "$work/tools" "$work/home/bin"
cp "${sources[0]}" "${sources[2]}" crates/nsh-bundler/examples/
cp "${sources[1]}" crates/nsh-testing/examples/
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64
cargo build --release "${build[@]}" -p nsh-bundler --features bundle --example live_bundle --example chunk_gates
cargo build --release "${build[@]}" -p nsh-testing --features bundle --example test_bundle
cargo build --release "${build[@]}" -p nsh-cli
mv "$CARGO_TARGET_DIR"/release/examples/{live_bundle,test_bundle,chunk_gates} "$work/tools/"
echo "$stamp" > "$work/tools/SOURCES"
mv "$CARGO_TARGET_DIR/release/nsh" "$work/home/bin/nsh"
"$work/home/bin/nsh" --version
# The CLI finds its runtimes and components next to where it runs.
for entry in "$cli"/*; do [[ ${entry##*/} == bin ]] || ln -s "$entry" "$work/home/"; done
[[ -e $cli-$revision ]] || mv "$work/home" "$cli-$revision"
mkdir -p "$new"
for name in live_bundle test_bundle chunk_gates SOURCES; do mv -f "$work/tools/$name" "$new/$name"; done
echo "Compiler $revision is ready"
