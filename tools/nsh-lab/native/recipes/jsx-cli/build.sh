#!/usr/bin/env bash
# Rebuild the VM compiler experiment from an unpacked, trusted NSH source.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
state=$(python3 -EsB "$here/../../paths.py")
proof=$(python3 -EsB "$here/../../../integration/machine.py" local proof)
seed="$proof/inputs/ready-jsx-cli-24aaed6"
mkdir -p "$state"
exec 8>"$state/.lock"
flock -n 8
mode=${1:-compiler}
case "$mode" in compiler|combined) ;; *) exit 64 ;; esac
out="$state/jsx-cli-$mode"
mkdir "$out"
work=$(mktemp -d "$state/jsx.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cp -a --reflink=auto "$seed/src" "$seed/cargo" "$work/"
while IFS= read -r -d '' pin; do
  cmp "$pin" "$work/src/${pin#"$here/src/"}"
done < <(find "$here/src" -type f -print0)
cd "$work/src"
printf '%s  %s\n' 3cfbc2ac3e90411f0e7198e3c13f89029748fa95e79b8c412aeaa2f805085e46 crates/nsh-cli/build.rs | sha256sum --check --strict -
export PATH="$proof/tools/.rustup/toolchains/1.100.1-x86_64-unknown-linux-gnu/bin:/usr/bin:/bin"
export HOME="$work" TMPDIR="$work" CARGO_HOME="$work/cargo" CARGO_TARGET_DIR="$work/target"
export CARGO_BUILD_JOBS=1 CARGO_INCREMENTAL=0 CARGO_NET_OFFLINE=true
build() {
  cargo build --release --locked --offline -p nsh-cli
  install "$CARGO_TARGET_DIR/release/nsh" "$out/$1"
  "$out/$1" --version
}
build nsh-pristine
patch --batch --forward --fuzz=0 -p1 -i "$here/$mode.patch"
if [[ $mode == combined ]]; then
  patch --batch --forward --fuzz=0 -p1 -i "$here/runtime-cli-export.patch"
fi
build nsh-patched
(cd "$out" && sha256sum nsh-pristine nsh-patched > CLI.SHA256)
