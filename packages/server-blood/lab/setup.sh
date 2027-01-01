#!/usr/bin/env bash
# Prepare an empty Ubuntu 24.04 x64 machine for the Blood server: download the
# inputs pinned in inputs.lock and lay them out where dev.sh looks for them.
#
#   bash packages/server-blood/lab/setup.sh --system   apt packages, Go and Node, as root
#   bash packages/server-blood/lab/setup.sh            compiler, Bun, kit, node_modules, as yourself
#
# Both can run again: finished parts are kept.
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$here/../../.." && pwd -P)
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo 'Linux x64 only. For arm64 see distribution/arm64-kit.sh, for macOS distribution/macos.' >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

get() { # name: downloads every file with that name into $work/name.N
  local name hash url n=0
  while read -r name hash url; do
    [[ $name == "$1" ]] || continue
    curl --proto '=https' --proto-redir '=https' --retry 3 -fsSL "$url" -o "$work/$1.$n"
    echo "$hash  $work/$1.$n" | sha256sum --strict --quiet -c -
    n=$((n+1))
  done < "$here/inputs.lock"
  (( n > 0 ))
}

if [[ ${1:-} == --system ]]; then
  [[ $(id -u) == 0 ]] || { echo 'Run --system as root' >&2; exit 1; }
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
    clang-18 clang lld g++ binutils git curl ca-certificates unzip xz-utils rsync jq file \
    libssl-dev libicu-dev libsqlite3-dev zlib1g-dev libsodium23 libgssapi-krb5-2 libpcre2-8-0 \
    bubblewrap iproute2 util-linux procps openssh-client >/dev/null
  # voice.sha256 pins the compiled voice libraries, and they carry the exact GCC
  # build. Ubuntu keeps older builds in its snapshot archive.
  gcc=13.3.0-6ubuntu2~24.04.1 at=20261101T000000Z packages=()
  for name in g++-13 gcc-13 cpp-13 {g++,gcc,cpp}-13-x86-64-linux-gnu gcc-13-base lib{gcc,stdc++,objc}-13-dev; do packages+=("$name=$gcc"); done
  if [[ $(dpkg-query -W -f '${Version}' g++-13) != "$gcc" ]] || ! command -v clang >/dev/null; then
    apt-get update -qq --snapshot "$at"
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends --allow-downgrades --snapshot "$at" "${packages[@]}" clang-18 clang >/dev/null
  fi
  if [[ ! -x /usr/local/go/bin/go || $(/usr/local/go/bin/go env GOVERSION) != go1.27* ]]; then
    get go
    [[ ! -e /usr/local/go ]] || { echo '/usr/local/go holds another version, move it away' >&2; exit 1; }
    tar -xzf "$work/go.0" -C /usr/local
  fi
  # OpenCode Core is started by the absolute path /usr/bin/node.
  if [[ $(/usr/bin/node -p 'process.versions.node.split(".")[0]' 2>/dev/null || :) != 24 ]]; then
    get node
    mkdir -p /opt/node24
    tar -xJf "$work/node.0" --strip-components=1 -C /opt/node24
    ln -sfn /opt/node24/bin/node /usr/bin/node
  fi
  install -d -m 1777 /tmp/opencode
  echo 'system ready'
  exit 0
fi

umask 077
blood=$HOME/.local/opt/blood-0.0.30
if [[ ! -x $blood/blood ]]; then
  get blood
  mkdir "$work/blood"
  tar -xzf "$work/blood.0" --no-same-owner -C "$work/blood"
  mkdir -p "$(dirname "$blood")"
  mv -T "$(dirname "$(find "$work/blood" -type f -name blood | head -1)")" "$blood"
fi
bun=$HOME/.local/opt/bun-1.4.5
if [[ ! -x $bun/bun ]]; then
  get bun
  mkdir -p "$bun"
  unzip -qjo "$work/bun.0" '*/bun' -d "$bun"
fi
export PATH="$bun:/usr/local/go/bin:$PATH"

kit=${OC_BLOOD_KIT:-$HOME/.local/share/openchamber-build/linux-x64-v4}
if [[ ! -s $kit/SHA256SUMS ]]; then
  part=$work/kit voice=$work/voice es=espeak-ng-ed530aa113046142eb5115cf2fc9157854d0ffe1
  mkdir -p "$part/blood" "$part/sysroot" "$voice/phon" "$voice/sherpa/sherpa-onnx/c-api" "$work/transcribe"
  # The compiler checks each package against the hash in package.lock.
  (cd "$repo/packages/server-blood" && HOME=$work/home XDG_CACHE_HOME=$work/cache "$blood/blood" pkg fetch)
  mkdir "$part/blood/pkgs"
  (cd "$work/cache/blood/v1/pkgs" && cp -R .{git,tag,ws}-* [0-9a-f]* "$part/blood/pkgs/")
  bash "$repo/packages/server-blood/distribution/awslc.sh" "$part/blood/pkgs" linux-x64
  get deb
  for file in "$work"/deb.*; do dpkg-deb -x "$file" "$part/sysroot"; done
  for name in espeak piper header sherpa transcribe; do get "$name"; done
  tar -xzf "$work/espeak.0" -C "$voice" "$es/src"
  tar -xzf "$work/piper.0" --strip-components=1 -C "$voice/phon"
  mv "$voice/phon/swift-api-examples/espeak-ng-data" "$voice/"
  cp "$work/header.0" "$voice/sherpa/sherpa-onnx/c-api/c-api.h"
  tar -xzf "$work/sherpa.0" --strip-components=1 -C "$voice" package/{libonnxruntime,libsherpa-onnx-c-api}.so
  bash "$repo/packages/server-blood/distribution/prepare-voice.sh" "$voice" "$part/sdk"
  tar -xzf "$work/transcribe.0" --strip-components=1 -C "$work/transcribe"
  NIX_BUILD_CORES=$(nproc) bash "$repo/packages/server-blood/distribution/prepare-transcribe.sh" "$work/transcribe" "$work/decoder"
  cp -R "$work/decoder/." "$part/sdk/"
  mv "$voice" "$part/voice"
  (cd "$part" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > "$work/sums" && mv "$work/sums" SHA256SUMS)
  mkdir -p "$(dirname "$kit")"
  mv -T "$part" "$kit"
fi
cd "$repo"
# Workflow engine inputs, OpenCode Core and the SDK builds come from bun.lock.
ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile
bun run --cwd packages/electron prepare:opencode-server
echo "ready. Add to PATH: $bun:/usr/local/go/bin:$blood"
