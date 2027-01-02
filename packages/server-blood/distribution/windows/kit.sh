#!/usr/bin/env bash
# Assemble the Windows release kit OPENCHAMBER_DESKTOP_SDK from a clean
# checkout on Linux x86_64:
#   kit.sh x64|arm64 NEW-OUTPUT-DIR
# NEW-OUTPUT-DIR is a staging directory; the archive and JSON are written
# beside it as win32-<arch>.tar.gz and win32-<arch>.json.  The JSON printed on
# stdout is one OPENCHAMBER_DESKTOP_SDK entry with an empty url.
#
# Inputs are located from the host or overridden by environment:
#   BLOOD_BIN, BUN_BIN, NODE_BIN, NPM_ROOT (or npm on PATH),
#   RUST_LLD, GO_ROOT, BLOOD_PKGS, VOICE_SOURCE, REFERENCE_ZIP,
#   ICU_INCLUDE (default /usr/include/unicode), OC_WINDOWS_CACHE,
#   PREVIOUS_TGZ (optional initial-release previous archive).
# The kit contains Microsoft CRT/SDK libraries, so it is private, not a
# public GitHub release asset.
set -euo pipefail
umask 077
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$here/../../../.." && pwd -P)
fail() { echo "$*" >&2; exit 1; }
[[ $# == 2 && $1 =~ ^(x64|arm64)$ ]] || fail 'Usage: kit.sh x64|arm64 NEW-OUTPUT-DIR, on Linux x86_64'
arch=$1
out=$(realpath -m "$2")
[[ $(uname -sm) == 'Linux x86_64' ]] || fail 'Run on Linux x64'
[[ ! -e $out && ! -L $out ]] || fail "Output exists: $out"
[[ -z $(git -C "$repo" status --porcelain --untracked-files=no) ]] || fail 'Use a clean checkout of the final commit'
[[ ! -e $out/../win32-$arch.tar.gz && ! -e $out/../win32-$arch.json ]] || fail "win32-$arch is already staged there"

pick() { # NAME candidate...
  local name=$1; shift
  for p in "$@"; do
    if [[ -n $p && -x $p ]]; then printf '%s\n' "$p"; return 0; fi
  done
  fail "Cannot find $name; set its environment variable"
}
blood=${BLOOD_BIN:-$(command -v blood || true)}
[[ -n $blood ]] || blood=$HOME/.local/opt/blood-0.0.30/blood
blood=$(pick blood "$blood" /usr/local/bin/blood)
bun=${BUN_BIN:-$(command -v bun || true)}
[[ -n $bun ]] || bun=$HOME/.local/opt/bun-1.4.5/bun
[[ -x $bun ]] || bun=$HOME/.bun/bin/bun
bun=$(pick bun "$bun" /usr/local/bin/bun)
node=$(pick node "${NODE_BIN:-$(command -v node || true)}" /usr/bin/node /usr/local/bin/node)
rust_lld=$(pick rust-lld "${RUST_LLD:-$(command -v rust-lld || true)}" "$HOME/peer-win.0SGPQDmr/tools/rust-lld" /usr/bin/rust-lld)
go_root=${GO_ROOT:-$(go env GOROOT 2>/dev/null || true)}
[[ -x $go_root/bin/go ]] || fail 'Set GO_ROOT to a Go 1.27 tree'
[[ $("$blood" --version 2>/dev/null) == 'blood 0.0.30 '* ]] || fail 'Need Blood 0.0.30'
[[ $("$bun" --version 2>/dev/null) == 1.4.5 ]] || fail 'Need Bun 1.4.5'
[[ $("$node" -p 'process.versions.node.split(".")[0]' 2>/dev/null) == 24 ]] || fail 'Need Node 24'
export PATH="$(dirname "$rust_lld"):$PATH" LD_LIBRARY_PATH="$(dirname "$rust_lld"):${LD_LIBRARY_PATH:-}"
command -v llvm-readobj-18 >/dev/null || fail 'Missing llvm-readobj-18 in PATH or beside rust-lld'
[[ -f $(dirname "$rust_lld")/libLLVM.so.23.1-rust-1.100.1-stable || -n ${OC_SKIP_LLVM_CHECK:-} ]] || fail 'libLLVM is missing beside rust-lld'

cache=$(realpath -m "${OC_WINDOWS_CACHE:-$HOME/.cache/openchamber/windows-native}")
mkdir -p "$(dirname "$out")"
mk=$(mktemp -d "$(dirname "$out")/.win-kit.XXXXXXXX")
trap 'chmod -R u+w "$mk" 2>/dev/null || true; rm -rf -- "$mk"' EXIT
kit=$mk/kit
mkdir -p "$kit"/{bin,lib,go,gomod,blood}

# Host tools used by the CI action on ubuntu-24.04.
cp "$blood" "$kit/bin/blood"
cp "$bun" "$kit/bin/bun"
cp "$node" "$kit/bin/node"
cp "$rust_lld" "$kit/bin/rust-lld"
if [[ -x $(dirname "$rust_lld")/llvm-readobj-18 ]]; then cp "$(dirname "$rust_lld")/llvm-readobj-18" "$kit/bin/llvm-readobj-18"; fi
cp "$(dirname "$rust_lld")"/libLLVM.so.* "$kit/lib/"
chmod 755 "$kit/bin/"*
# npm is kept with its node_modules so bin/npm works from the extracted kit.
npm_root=${NPM_ROOT:-}
if [[ -z $npm_root ]]; then
  npm_bin=${NPM_BIN:-$(command -v npm || true)}
  if [[ -n $npm_bin ]]; then npm_root=$(cd "$(dirname "$(readlink -f "$npm_bin")")/.." && pwd -P || true); fi
fi
if [[ -n ${npm_root:-} && -f $npm_root/bin/npm-cli.js ]]; then
  cp -R "$npm_root" "$kit/lib/node_modules-npm"
  cat > "$kit/bin/npm" <<'EOF'
#!/bin/sh
here=$(cd "$(dirname "$0")" && pwd -P)
exec "$here/node" "$here/../lib/node_modules-npm/bin/npm-cli.js" "$@"
EOF
  chmod 700 "$kit/bin/npm"
else
  fail 'Set NPM_ROOT to a Node 24 npm package directory (containing bin/npm-cli.js)'
fi
cp -R "$go_root/." "$kit/go/"
chmod -R u+rwX,go+rX,go-w "$kit/go" || true

# Go packages used by the launcher and the Windows CLI package build.
for module in "$repo/packages/server-blood/distribution/windows/launcher" "$repo/packages/server-blood/integration/cli-native-session"; do
  (cd "$module" && GOENV=off GOWORK=off GOCACHE="$cache/go-build" GOMODCACHE="$kit/gomod" go mod download)
done

# Blood packages and std store from the host cache.
pkgs=${BLOOD_PKGS:-}
if [[ -z $pkgs ]]; then
  for p in "$HOME/.cache/blood/v1/pkgs" "$HOME/win-native-20270101/home/.cache/blood/v1/pkgs"; do
    if [[ -d $p ]]; then pkgs=$p; break; fi
  done
fi
[[ -n $pkgs && -d $pkgs ]] || fail 'Set BLOOD_PKGS to the Blood v1/pkgs cache'
cp -R "$pkgs" "$kit/blood/pkgs"
# AWS-LC is built for the target by awslc.sh during the CI build; never ship
# another architecture's native cache entry.
rm -rf "$kit/blood/pkgs/native"
std_dir=${BLOOD_STD:-$(dirname "$blood")/std-store}
[[ -d $std_dir ]] || fail 'Set BLOOD_STD to the std-store directory beside Blood'
cp -R "$std_dir" "$kit/blood/std"

# Build Core for the target from this checkout.
if [[ ! -d $repo/node_modules ]]; then
  (cd "$repo" && ELECTRON_SKIP_BINARY_DOWNLOAD=1 "$bun" install --frozen-lockfile --ignore-scripts)
fi
mkdir -p "$cache/core-downloads"
(cd "$repo" && "$bun" packages/server-blood/distribution/windows/core.mjs "$arch" "$kit/core" "$cache/core-downloads" > "$mk/core.log" 2>&1) || { tail -80 "$mk/core.log" >&2; exit 1; }

reference=${REFERENCE_ZIP:-}
if [[ -z $reference || ! -s $reference ]]; then
  for p in "$HOME/win-native-20270101/arm64/reference/reference.zip" "$HOME/win-native-20270101/reference.zip"; do
    if [[ -s $p ]]; then reference=$p; break; fi
  done
fi
[[ -n $reference && -s $reference ]] || fail 'Set REFERENCE_ZIP to the approved reference checks archive'
reference=$(realpath -e "$reference")
echo '2e2a70539e48b4a839467021fe526cc88e38c41e7adb3d742586d3dcf33497d6  '"$reference" | sha256sum --strict --quiet -c -

voice=${VOICE_SOURCE:-$HOME/win-native-20270101/voice-src}
[[ -d $voice ]] || fail 'Set VOICE_SOURCE to the pinned espeak/phon/sherpa source tree'
mkdir -p "$mk/raw"
env VOICE_SOURCE="$voice" ICU_INCLUDE="${ICU_INCLUDE:-/usr/include/unicode}" RUST_LLD="$rust_lld" \
  bash "$here/native-sdk.sh" "$arch" "$mk/raw/windows" "$mk/raw/work" "$cache" > "$mk/native-sdk.log" 2>&1 || { tail -100 "$mk/native-sdk.log" >&2; exit 1; }

if [[ $arch == arm64 ]]; then
  cp -R "$mk/raw/windows" "$kit/windows"
  cp "$reference" "$kit/reference.zip"
  PATH="$kit/bin:$PATH" LD_LIBRARY_PATH="$kit/lib:${LD_LIBRARY_PATH:-}" GOENV=off GOWORK=off GOCACHE="$cache/go-build" \
    bash "$here/sdk.sh" arm64 "$mk/raw/windows" "$reference" "$mk/sdk-link" "$mk/checks.zip" > "$mk/sdk.log" 2>&1 || { tail -100 "$mk/sdk.log" >&2; exit 1; }
  checks_sha=$(sha256sum "$mk/checks.zip" | cut -d' ' -f1)
else
  cp -R "$mk/raw/windows" "$mk/x64-windows"
  PATH="$kit/bin:$PATH" LD_LIBRARY_PATH="$kit/lib:${LD_LIBRARY_PATH:-}" GOENV=off GOWORK=off GOCACHE="$cache/go-build" \
    bash "$here/sdk.sh" x64 "$mk/x64-windows" "$reference" "$kit/link" "$kit/checks.zip" > "$mk/sdk.log" 2>&1 || { tail -100 "$mk/sdk.log" >&2; exit 1; }
  printf '%s\n' "$kit/bin/rust-lld" > "$kit/link/rust-lld.path"
fi
if [[ -n ${PREVIOUS_TGZ:-} && -s $PREVIOUS_TGZ ]]; then cp "$PREVIOUS_TGZ" "$kit/previous.tgz"; fi
rm -rf "$mk/raw"
# Confirm the generated kit contains no host-only staging references.
[[ ! -e $kit/link/rust-lld.path ]] || grep -q . "$kit/link/rust-lld.path"

archive=$(dirname "$out")/win32-$arch.tar.gz
json=$(dirname "$out")/win32-$arch.json
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go-rwx' -C "$kit" -cf - . | gzip -n > "$archive"
sha=$(sha256sum "$archive" | cut -d' ' -f1)
core_sha=$(sha256sum "$kit/core/SHA256SUMS" | cut -d' ' -f1)
if [[ $arch == arm64 ]]; then
  printf '{"win32-arm64":{"url":"","sha256":"%s","core_sha256":"%s","checks_sha256":"%s"}}\n' "$sha" "$core_sha" "$checks_sha" | tee "$json"
else
  printf '{"win32-x64":{"url":"","sha256":"%s","core_sha256":"%s"}}\n' "$sha" "$core_sha" | tee "$json"
fi
echo "Built $archive (private: contains Microsoft CRT/SDK libraries)" >&2
