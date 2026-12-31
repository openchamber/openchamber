#!/bin/bash
# Disposable, offline Apple silicon VM. The caller supplies already approved inputs.
set -euo pipefail
umask 077
[[ $# == 4 && $1 == --disposable-vm && $3 =~ ^[0-9a-f]{64}$ && $4 =~ ^[0-9a-f]{64}$ ]] || {
  echo 'mac.sh --disposable-vm KIT CORE_SHA256 NATIVE_SHA256' >&2
  exit 2
}
[[ $(uname -sm) == 'Darwin arm64' && $(id -u) != 0 ]]
[[ $(sysctl -n kern.hv_vmm_present) == 1 ]]
[[ $(xcodebuild -version | head -1) == 'Xcode 27.'* ]]
[[ $(xcrun --sdk macosx --show-sdk-version) == 27.* ]]
if route -n get -inet default >/dev/null 2>&1 || route -n get -inet6 default >/dev/null 2>&1; then
  echo 'Disconnect the VM network first' >&2
  exit 2
fi
kit=$(cd "$2" && pwd -P)
cd "$(dirname "$0")"
shasum -a 256 -c FILES >/dev/null
shasum -a 256 FILES
base=/private/tmp/opencode
mkdir -m 700 "$base"
trap 'rm -rf "$base"' EXIT
work=$(mktemp -d "$base/oc-dist.XXXXXXXX")
mkdir -p "$work/home/.cache/blood/v1"
cp -R receipts "$work/home/.cache/blood/v1/pkgs"
cp -R packages "$work/"
cd "$work/packages/server-blood"
tools=$(dirname "$(command -v blood)"):$(dirname "$(command -v bun)"):$(dirname "$(command -v go)")
run() {
  /usr/bin/env -i PATH="$tools:/usr/bin:/bin:/usr/sbin:/sbin" HOME="$work/home" \
    TMPDIR="$work" XDG_CACHE_HOME="$work/home/.cache" LC_ALL=C \
    DEVELOPER_DIR="$(xcode-select -p)" GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off "$@"
}
run bash integration/mac-package/build.sh "$kit" "$3" "$4" "$work/image"
mv install "$work/image"
run env OC_MAC_IMAGE="$work/image" go -C integration/mac-deps test -count=1 -run '^TestServer$' .
