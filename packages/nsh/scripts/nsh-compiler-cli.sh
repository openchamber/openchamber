#!/bin/bash
# Builds the nsh CLI with the compiler patches of a checkout (patches/nsh-compiler)
# on this machine, beside the released one, where scripts/nsh-compiler.sh looks for it.
# Ends at once when the CLI of this revision is there. Run scripts/setup.sh first.
#
#   packages/nsh/scripts/nsh-compiler-cli.sh [PACKAGE]
#
# PACKAGE is the packages/nsh of another checkout, for its revision instead of this one's.
# The build server makes its programs with tools/nsh-lab/loop/compiler.sh.
set -euo pipefail

own=$(cd "$(dirname "$0")/.." && pwd -P)
package=$(cd "${1:-$own}" && pwd -P)
version=$(sed -n 's/^NSH_PINNED_VERSION=//p' "$package/scripts/nsh")
commit=24aaed6cad66d4456cbaae5145694dd9c1aafae0
[[ $version == 0.9.0 ]] || { echo "nsh-compiler-cli.sh: pin the source commit of nsh $version first" >&2; exit 1; }
home=$(cd "${OPENCHAMBER_NSH_HOME:-$HOME/.openchamber-nsh}" && pwd -P)
revision=$(sh "$package/scripts/nsh-compiler.sh" --revision)
[[ -n $revision ]] || { echo "patches/nsh-compiler/series is empty: the released nsh is right"; exit; }
released=$(cd "$home/nsh-$version" && pwd -P)
[[ ! -x $released-$revision/bin/nsh ]] || { echo "nsh with the compiler patches $revision is there already"; exit; }

work=$(mktemp -d "$home/.compiler-build.XXXXXX")
trap 'rm -rf "$work"' EXIT
engine=$home/nsh-source-$commit
if [[ ! -d $engine ]]; then
  git init -q "$work/source"
  git -C "$work/source" fetch -q --depth 1 https://github.com/longbridge/nsh "$commit"
  git -C "$work/source" checkout -q --detach "$commit"
  rm -rf "$work/source/.git"
  mv "$work/source" "$engine"
fi
# The patches can name a crate of the registry, which has to hold it by then.
cargo fetch --locked --manifest-path "$engine/Cargo.toml"
source "$own/../../tools/nsh-lab/loop/compiler-source.sh"
export CARGO_TARGET_DIR=$work/target CARGO_INCREMENTAL=0 CARGO_PROFILE_RELEASE_DEBUG=0
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64
unset CARGO_BUILD_BUILD_DIR
cargo build --release --offline --locked -p nsh-cli
mkdir -p "$work/home/bin"
mv "$CARGO_TARGET_DIR/release/nsh" "$work/home/bin/nsh"
"$work/home/bin/nsh" --version
# The CLI finds its runtimes and components next to where it runs.
for entry in "$released"/*; do [[ ${entry##*/} == bin ]] || ln -s "$entry" "$work/home/"; done
[[ -x $released-$revision/bin/nsh ]] || { rm -rf "$released-$revision"; mv "$work/home" "$released-$revision"; }
echo "nsh with the compiler patches $revision is ready"
