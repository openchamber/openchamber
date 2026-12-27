# The engine's workspace with the compiler patches of a checkout, for compiler.sh, `loop engine-test nsh-bundler` and packages/nsh/scripts/nsh-compiler-cli.sh. To be sourced by bash
# with `work`, a folder whose `engine` is made here, and `package`, the checkout's packages/nsh. Ends in that `engine`.
# A place has a HOME of its own, so `loop engine-test` gives the machine's as `machine_home`. A machine without the lab gives its own copy of the sources as
# `engine`, with cargo on PATH.
set -euo pipefail
machine_home=${machine_home:-$HOME}
lane=$machine_home/oc-workers/nsh-proof
lab_engine=$lane/jobs/live-stand-helper/engine
engine=${engine:-$lab_engine}
patches=$package/patches/nsh-compiler
[[ -f $patches/series ]] || { echo "this checkout has no patches/nsh-compiler/series" >&2; exit 1; }
# The queue's own store of crates lacks some that the CLI needs.
[[ $engine != "$lab_engine" ]] || export PATH="$lane/tools/.rustup/toolchains/1.100.1-x86_64-unknown-linux-gnu/bin:$PATH" CARGO_HOME=$machine_home/.cargo
echo "7727806ca4b7068fa8762efe2b30a6e4bde9986e142aee5b8ae6e138138eb031  $engine/Cargo.lock" | shasum -a 256 -c -
# Git Bash on Windows has no rsync, and there the sources are never built in place.
if command -v rsync >/dev/null; then rsync -a --exclude target "$engine/" "$work/engine/"; else mkdir -p "$work/engine" && cp -R "$engine/." "$work/engine/"; fi
cd "$work/engine"
# NSH takes QuickJS from crates.io. A patch for it needs the sources here, in a folder that is no member of the workspace.
if grep -qs '^+++ b/crates/quickjs-jit-sys/' "$patches"/*.patch; then
  cp -R "${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/quickjs-jit-sys-0.14.2 crates/quickjs-jit-sys
  chmod -R u+w crates/quickjs-jit-sys
  # On Windows `python3` can be the Store's placeholder, which runs nothing.
  python=python3
  python3 -c '' 2>/dev/null || python=python
  "$python" - <<'PY'
from pathlib import Path
def edit(path, old, new):
    text = Path(path).read_text()
    assert text.count(old) == 1, (path, old)
    Path(path).write_bytes(text.replace(old, new).encode())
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
  part=(--include="${only:-*}")
  # It also takes a path that names nothing.
  [[ -n $(git apply --numstat "${part[@]}" "$patches/$patch") ]] || { echo "$patch changes nothing${only:+ in $only}" >&2; exit 1; }
  # Two lines around a change are enough: an engine patch follows others of its list, which are not here.
  git apply -C2 --whitespace=nowarn "${part[@]}" "$patches/$patch" || { echo "$patch does not apply" >&2; exit 1; }
  echo "applied $patch${only:+, only $only}"
done < "$patches/series"
