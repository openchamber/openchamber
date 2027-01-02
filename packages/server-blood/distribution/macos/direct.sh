#!/usr/bin/env bash
# From a clean checkout with offline build inputs. Apple silicon also builds Intel.
set -euo pipefail
umask 077
[[ $# == 7 && $1 =~ ^(x64|arm64)$ && $3 =~ ^[0-9a-f]{64}$ && $5 =~ ^[0-9a-f]{64}$ ]] || {
  echo 'direct.sh ARCH KIT NATIVE_SHA256 CORE_DIR CORE_SHA256 UI_ROOT OUTPUT' >&2
  exit 2
}
[[ $(uname -sm) == 'Darwin arm64' && $(id -u) != 0 && $(bun --version) == 1.4.5 ]]
if [[ ${OC_MAC_DRY_RUN:-0} == 1 ]]; then
  [[ -z ${OC_MAC_IDENTITY:-} && -z ${OC_MAC_TEAM_ID:-} ]]
else
  [[ ${OC_MAC_IDENTITY:?Developer ID Application identity required} != - ]]
  [[ ${OC_MAC_TEAM_ID:?Developer team required} =~ ^[A-Z0-9]{10}$ ]]
fi
export OC_MAC_ARCH=$1 LC_ALL=C COPYFILE_DISABLE=1
export GOENV=off GOWORK=off GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOTELEMETRY=off
export BLOOD_STD_SNAPSHOT=0
unset BLOOD_DB BLOOD_CC BLOOD_PKG_CACHE OC_DEV OC_NATIVE_PREFIX OC_OPENSSL_INCLUDE OC_OPENSSL_LIB oc_native_key
unset OC_MAC_CC OC_MAC_FLOOR
if [[ -n ${OC_NIX_MAC_CC:-} ]]; then
  [[ -n ${NIX_BUILD_TOP:-} && ${OC_MAC_DRY_RUN:-0} == 1 ]]
  export OC_MAC_CC="$OC_NIX_MAC_CC"
fi
# Rosetta of macOS 13 and 14 has no AVX. Every Apple silicon runs the arm64 default.
if [[ $1 == x64 ]]; then export BLOOD_CPU=generic; fi
kit=$(realpath -e "$2")
core=$(realpath -e "$4")
ui=$(realpath -e "$6")
out=$(realpath -m "$7")
[[ ! -e $out && ! -L $7 && -d $(dirname "$out") ]]
cd "$(dirname "$0")/../.."
server=$(pwd -P)
mac=$server/distribution/macos
export BLOOD_CC="$mac/cc/clang"
platform=$mac/overlay/integration
source "$platform/mac-package/limits.sh"
oc_blood "${BLOOD:-blood}"
[[ $(go env GOVERSION) == go1.27.0 ]]
arch=arm64 triple=aarch64-apple-darwin goarch=arm64
if [[ $1 == x64 ]]; then arch=x86_64 triple=x86_64-apple-darwin goarch=amd64; fi
scratch=$(mktemp -d "$(dirname "$out")/.mac-direct.XXXXXXXX")
relocated=
trap 'rm -rf "$scratch" ${relocated:+"$relocated"}' EXIT
work=$scratch/packages/server-blood
root=$scratch/direct
mkdir -p "$root"/{bin,libexec,server} "$scratch/cache"
export BLOOD_CACHE_DIR=$scratch/cache/blood
mkdir -p "$BLOOD_CACHE_DIR/v1"
cp -R "$kit/blood/pkgs" "$BLOOD_CACHE_DIR/v1/"
bash "$server/distribution/awslc.sh" "$BLOOD_CACHE_DIR/v1/pkgs" "macos-$1"
export OC_MAC_BUN=$kit/bun
[[ $(sha256sum < "$kit/native.json" | cut -d' ' -f1) == "$3" ]]
[[ $(sha256sum < "$OC_MAC_BUN" | cut -d' ' -f1) == "$(node -p 'require(process.argv[1]).bun' "$kit/native.json")" ]]
lipo "$OC_MAC_BUN" -verify_arch "$arch"
cp -R "$ui/dist" "$ui/data" "$root/"
cp -R "$core" "$root/libexec/opencode-server"
(cd "$root" && node "$mac/direct.mjs" inputs "$5")
source "$mac/stage.sh"
mac_sources "$work" "$kit"
deps=$scratch/mac-deps
go -C "$platform/mac-deps" build -o "$deps" .
cd "$work"
MACOSX_DEPLOYMENT_TARGET=$("$deps" accept "$kit/native" "$kit/native.json" "$3")
export MACOSX_DEPLOYMENT_TARGET OC_MAC_FLOOR=$MACOSX_DEPLOYMENT_TARGET
cp -R "$kit/native/lib" lib
cp -R "$kit/native/include/." include/
GOARCH=$goarch CGO_ENABLED=1 CC=clang CGO_CFLAGS="-arch $arch" CGO_LDFLAGS="-arch $arch" \
  go -C git build -tags netgo -trimpath -buildvcs=false -buildmode=c-archive -o "$work/lib/libocgittransport.a" .
mv lib/libocgittransport.h include/
build() {
  (cd "$1" && BLOOD_DB="$scratch/$2-store" "${BLOOD:-blood}" build "$2.main" --target "$triple" --release -o "$3")
}
build owner npmowner "$root/libexec/npm-owner"
build commands occli "$root/libexec/oc-cli-commands"
build workflow wfhost "$root/libexec/oc-workflow-vm"
mkdir -p engine/node_modules
for spec in psychoscript@0.20.0 acorn@8.16.0; do
  sources=("$server/../../node_modules/.bun/$spec"*/node_modules/"${spec%@*}")
  [[ ${#sources[@]} == 1 && -d ${sources[0]} ]]
  cp -R "${sources[0]}" engine/node_modules/
done
cp "$server"/integration/{workflow-native-engine/compiler,native-workflow-host/engine}.mjs engine/
bun --no-install --no-env-file "$server/distribution/workflow-vm.mjs" "$work/engine" "$root/libexec" psychoscript@0.20.0 acorn@8.16.0
printf '%s\n' '<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>' > jit.plist
sign() {
  local file=$1
  shift
  if [[ ${OC_MAC_DRY_RUN:-0} == 1 ]]; then
    local options=runtime,hard,kill
    # Ad hoc loaders have no Team ID. Both CLI targets use the same signing mode.
    case "$file" in
      */libexec/server|*/libexec/npm-owner|*/bin/openchamber|libexec/opencode-server/node) options=hard,kill ;;
    esac
    codesign --force --sign - --timestamp=none --options "$options" "$@" "$file"
  else
    codesign --force --sign "$OC_MAC_IDENTITY" --timestamp --options runtime,hard,kill "$@" "$file"
  fi
}
sign "$root/libexec/oc-workflow-vm"
sign "$root/libexec/oc-workflow-engine" --entitlements "$work/jit.plist"
"$deps" workflow "$root/libexec" "$work/server"
sign "$root/libexec/npm-owner"
bun --no-install --no-env-file "$server/distribution/shell-pins.mjs" "$work" "$ui/dist" "$ui/ui-dist.sha256"
bun --no-install --no-env-file "$server/distribution/builtins.mjs" "$work" 0
if [[ -d built-in-extensions ]]; then
  cp -R built-in-extensions "$root/libexec/"
  mv built-in-extensions "$root/server/"
else
  mkdir "$root/server/built-in-extensions"
  cp "$server/../extensions/registry.json" "$root/server/built-in-extensions/"
fi
account=
PATH="$mac/cc:$PATH" source "$server/distribution/clang.sh"
"${BLOOD:-blood}" check
"${BLOOD:-blood}" lint server
"${BLOOD:-blood}" build server.main --release --target "$triple" -o "$root/libexec/server"
sign "$root/libexec/server"
cli=$server/integration/cli-native-package
version=$(cat "$root/libexec/version")
cdhash() {
  local digest info
  info=$(codesign -dv --verbose=4 "$1" 2>&1) || return 1
  if [[ ${OC_MAC_DRY_RUN:-0} == 1 ]]; then
    # The pinned CodeDirectory includes these flags. csops omits CS_ADHOC.
    [[ $info == *" flags=0x302(adhoc,hard,kill) "* ]] || return 1
  fi
  digest=$(sed -n 's/^CDHash=//p' <<< "$info")
  [[ $digest =~ ^[0-9a-f]{40}$ ]] || return 1
  printf '%s' "$digest"
}
server_hash=$(cdhash "$root/libexec/server")
owner_hash=$(cdhash "$root/libexec/npm-owner")
cli_mode=-UOC_MAC_ADHOC_CLI
if [[ ${OC_MAC_DRY_RUN:-0} == 1 ]]; then cli_mode=-DOC_MAC_ADHOC_CLI=1; fi
clang -arch "$arch" -O2 -Wall -Wextra -Werror "$cli_mode" "-DOC_VERSION=\"$version\"" "$cli/cli.c" \
  "-DOC_SERVER_HASH=\"$server_hash\"" "-DOC_OWNER_HASH=\"$owner_hash\"" -I"$platform/../server" \
  -L"$work/lib" -lsodium '-Wl,-rpath,@executable_path/../lib' -o "$root/bin/openchamber"
sign "$root/bin/openchamber"
cp "$root/bin/openchamber" "$root/bin/openchamber-native"
sign "$root/libexec/oc-cli-commands"
if [[ -z ${OC_NIX_MAC_CC:-} ]]; then
  # JS modules of the npm package call the Blood code through this file.
  BLOOD_CC="$mac/cc/clang" node "$server/distribution/npm/build-native.mjs" "$root/bin/openchamber.node" --target "darwin-$1"
  sign "$root/bin/openchamber.node"
fi
mkdir "$root/lib"
for lib in lib/*.dylib; do
  install -m 755 "$lib" "$root/$lib"
  sign "$root/$lib"
done
install -m 755 "$platform/mac-package/launcher.sh" "$root/bin/openchamber-server"
install -m 444 "$server/integration/startup-discovery/discover.sh" "$root/libexec/discover.sh"
cd "$root"
while IFS= read -r -d '' file; do
  case "$(file -b "$file")" in
    Mach-O*)
      if [[ $file == libexec/opencode-server/node ]]; then sign "$file" --entitlements "$work/jit.plist"
      else sign "$file"; fi ;;
  esac
done < <(find libexec/opencode-server -type f -print0)
if [[ -z ${OC_NIX_MAC_CC:-} ]]; then "$deps" floor "$root"; fi
sha256sum libexec/server > ui-server.sha256
cat "$ui/ui-dist.sha256" >> ui-server.sha256
node "$mac/direct.mjs" seal
tar --format=gnu --sort=name --owner=0 --group=0 --numeric-owner --mode=u=rwX,go=rX -czf "$scratch/archive" .
parent=/private/tmp/opencode
if [[ -n ${OC_NIX_MAC_CC:-} ]]; then parent="$scratch/relocation"; fi
mkdir -p "$parent"
[[ -O $parent && ! -L $parent ]]
relocated=$(mktemp -d "$parent/oc-install-XXXXXXXX")
cd "$relocated"
mkdir 'relocated direct'
tar -xzf "$scratch/archive" -C 'relocated direct'
cd 'relocated direct'
# The Nix sandbox cannot listen. Its installed CLI runs in nix-eval instead.
if [[ -z ${OC_NIX_MAC_CC:-} ]]; then export OC_MAC_CHECK_CLI=1; fi
node "$mac/direct.mjs" verify
ln "$scratch/archive" "$out"
sha256sum "$out"
