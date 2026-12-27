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

# Windows refuses to rename what another program still reads, such as its virus scanner.
rename() {
  local try
  for try in {1..60}; do
    ! mv "$1" "$2" || return 0
    sleep 2
  done
  return 1
}

work=$(mktemp -d "$home/.compiler-build.XXXXXX")
trap 'rm -rf "$work"' EXIT
# The finished CLI waits here, out of reach of that cleanup: when a later step fails, the next run goes on from it.
built=$home/.compiler-built-$version-$revision
if [[ ! -f $built ]]; then
  engine=$home/nsh-source-$commit
  if [[ ! -d $engine ]]; then
    git init -q "$work/source"
    git -C "$work/source" fetch -q --depth 1 https://github.com/longbridge/nsh "$commit"
    git -C "$work/source" -c core.autocrlf=false checkout -q --detach "$commit"
    rm -rf "$work/source/.git"
    rename "$work/source" "$engine"
  fi
  # The patches can name a crate of the registry, which has to hold it by then.
  # From there: in packages/nsh cargo would take the app's own engine crates from .cargo/config.toml.
  (cd "$engine" && cargo fetch --locked)
  source "$own/../../tools/nsh-lab/loop/compiler-source.sh"
  export CARGO_TARGET_DIR=$work/target CARGO_INCREMENTAL=0 CARGO_PROFILE_RELEASE_DEBUG=0
  export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64
  unset CARGO_BUILD_BUILD_DIR
  cargo build --release --offline --locked -p nsh-cli
  made=$CARGO_TARGET_DIR/release/nsh
  [[ ! -f $made.exe ]] || made=$made.exe
  cp "$made" "$built.$$"
  rename "$built.$$" "$built"
fi
exe=
[[ ! -f $released/bin/nsh.exe ]] || exe=.exe
mkdir -p "$work/home/bin"
cp "$built" "$work/home/bin/nsh$exe"
"$work/home/bin/nsh" --version || {
  rm -f "$built"
  echo "the built nsh does not run; the next run builds it again" >&2
  exit 1
}
# The CLI finds its runtimes and components next to where it runs.
for entry in "$released"/*; do [[ ${entry##*/} == bin ]] || ln -s "$entry" "$work/home/"; done
if [[ ! -x $released-$revision/bin/nsh ]]; then
  rm -rf "$released-$revision"
  rename "$work/home" "$released-$revision"
fi
rm -f "$built"
echo "nsh with the compiler patches $revision is ready"
