#!/usr/bin/env bash
# Assemble the release kit of one Mac target, OPENCHAMBER_DESKTOP_SDK.
#
# On Ubuntu x64, from a checkout of the release commit with its dependencies
# installed. LINUX-KIT is the linux-x64 kit, its packages and voice sources fit
# both systems. Everything that needs no Apple tool is done here:
#   kit.sh prepare x64|arm64 LINUX-KIT NEW-DIRECTORY
#
# On an Apple silicon Mac with Xcode selected, from the same commit. LIBS is
# the result of distribution/libs.sh for the same target:
#   kit.sh finish PREPARED-DIRECTORY LIBS
#
# finish writes darwin-ARCH.tar.gz and darwin-ARCH.json beside the directory.
# The JSON is the entry of OPENCHAMBER_DESKTOP_SDK without its "url".
set -euo pipefail
umask 077
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$here/../../../.." && pwd -P)
fail() { echo "$*" >&2; exit 1; }
sums() { # Manifest of a directory, relative names, without the manifest itself.
  (cd "$1" && find . -type f ! -path ./SHA256SUMS -print0 | sort -z | xargs -0 shasum -a 256 | sed 's#  \./#  #' | sort > "$2" && mv "$2" SHA256SUMS)
}

prepare() {
  [[ $# == 3 && $1 =~ ^(x64|arm64)$ && $(uname -sm) == 'Linux x86_64' ]] || fail 'Usage: kit.sh prepare x64|arm64 LINUX-KIT NEW-DIRECTORY, on Linux x64'
  local arch=$1 inputs out kit
  inputs=$(realpath -e "$2")
  out=$(realpath -m "$3")
  [[ -z $(git -C "$repo" status --porcelain --untracked-files=no) ]] || fail 'Use a clean checkout of the release commit'
  mkdir "$out" "$out/in" "$out/archives"
  kit=$out/kit
  mkdir -p "$kit"/{bin,blood,gomod}
  cd "$out/in"
  local key hash url file
  while read -r key hash url; do
    [[ $key == all || $key == node-host || $key == *-"$arch" ]] || continue
    file=${url##*/}
    file=${file/sha256:/bottle-}
    case "$url" in https://ghcr.io/v2/homebrew/*) auth=(-H 'Authorization: Bearer QQ==') ;; *) auth=(-H 'Accept: */*') ;; esac
    curl --proto '=https' --proto-redir '=https' --retry 3 -fsSL "${auth[@]}" "$url" -o "$file"
    echo "$hash  $file" | sha256sum --strict --quiet -c -
    case "$file" in
      blood-*) tar -xzf "$file" -C "$kit/bin" ;;
      go1*) tar -xzf "$file" -C "$kit" ;;
      bun-darwin-aarch64.zip) unzip -qjo "$file" '*/bun' -d "$kit/bin" ;;
      node-*) mkdir "$key"; tar -xzf "$file" --strip-components=1 -C "$key" ;;
      sherpa-*) mv "$file" "$out/archives/" ;;
      bottle-*) mkdir -p brew; tar -xzf "$file" -C brew ;;
    esac
    if [[ $key == bun-target-* ]]; then unzip -qjo "$file" '*/bun' -d "$kit"; fi
    rm -f "$file"
  done < "$here/kit.lock"
  # The build host runs arm64 Node, Core ships the one of the target.
  cp -R node-host/. "$kit/"
  node=node-host/bin/node
  if [[ $arch == x64 ]]; then node=node-x64/bin/node; fi
  # GNU names, without the programs that need Homebrew libraries.
  cp brew/gnu-tar/*/bin/gtar "$kit/bin/tar"
  for file in brew/coreutils/*/bin/g*; do
    if grep -aq '@@HOMEBREW' "$file"; then continue; fi
    cp "$file" "$kit/bin/$(basename "$file" | sed 's/^g//')"
  done
  # Those of coreutils need the OpenSSL of Homebrew. The sort of macOS will do.
  printf '#!/bin/sh\nexec /usr/bin/shasum -a 256 "$@"\n' > "$kit/bin/sha256sum"
  chmod 755 "$kit/bin/sha256sum"
  for file in cp cut install mktemp mv realpath tr wc; do
    [[ -x $kit/bin/$file ]] || fail "The coreutils bottle has no usable $file"
  done

  (cd "$inputs" && sha256sum --strict --quiet -c SHA256SUMS)
  cp -R "$inputs/blood/pkgs" "$kit/blood/"
  # Only the lockfile's packages, and the AWS-LC of the target.
  rm -rf "$kit/blood/pkgs/native"
  bash "$here/../awslc.sh" "$kit/blood/pkgs" "macos-$arch"
  cp -R "$inputs/sdk/data" "$kit/data"
  mkdir "$out/voice"
  cp -R "$inputs/voice"/{espeak-ng-*,phon,sherpa} "$out/voice/"

  # The process probe is a Mac program, finish compiles it.
  mkdir "$out/stub"
  printf '#!/bin/sh\nexit 0\n' > "$out/stub/cc"
  chmod 700 "$out/stub/cc"
  (cd "$repo/packages/electron" && PATH="$out/stub:$PATH" OPENCHAMBER_OPENCODE_SERVER_PLATFORM=darwin OPENCHAMBER_TARGET_ARCH="$arch" \
    OC_KIT_CORE="$kit/core" bun -e 'import { prepareOpenCodeServer } from "./scripts/prepare-opencode-server.mjs";
      await prepareOpenCodeServer({ outputDir: process.env.OC_KIT_CORE, arch: process.env.OPENCHAMBER_TARGET_ARCH });')
  cp "$node" "$kit/core/node"
  for file in "$kit/bun" "$kit/core/node" "$kit/core/assets/ripgrep/rg"; do
    file "$file" | grep -q "Mach-O 64-bit.*$([[ $arch == x64 ]] && echo x86_64 || echo arm64)" || fail "Wrong processor: $file"
  done
  for file in "$kit"/{bin/{blood,bun,node,tar,realpath},go/bin/go}; do
    file "$file" | grep -q 'Mach-O 64-bit.*arm64' || fail "Wrong processor: $file"
  done
  git -C "$repo" rev-parse HEAD > "$out/commit"
  echo "$arch" > "$out/arch"
  rm -rf "$out/in" "$out/stub"
  echo "Prepared darwin-$arch in $out. Pack it with tar, unpack it on the Mac and run finish there."
}

finish() {
  [[ $# == 2 && $(uname -sm) == 'Darwin arm64' ]] || fail 'Usage: kit.sh finish PREPARED-DIRECTORY LIBS, on an Apple silicon Mac'
  local out libs arch kit name
  out=$(cd "$1" && pwd -P)
  libs=$(cd "$2" && pwd -P)
  arch=$(< "$out/arch")
  kit=$out/kit
  name=darwin-$arch
  [[ $(git -C "$repo" rev-parse HEAD) == "$(< "$out/commit")" ]] || fail "Check out $(< "$out/commit") first, Core belongs to it"
  [[ ! -e $out/../$name.tar.gz && ! -e $kit/native ]] || fail "$name is finished already"
  export PATH="$kit/bin:$kit/go/bin:/usr/bin:/bin:/usr/sbin:/sbin" GOENV=off GOPROXY=off GOTOOLCHAIN=local GOWORK=off
  [[ $(blood --version) == 'blood 0.0.30 '* && $(go env GOVERSION) == go1.27.0 && $(bun --version) == 1.4.5 ]]
  (cd "$repo/packages/electron" && node --input-type=module -e 'import { buildMacOSProcessProbe } from "./scripts/opencode-server-staging.mjs";
    buildMacOSProcessProbe(...process.argv.slice(1));' "$kit/core" "$arch")
  sums "$kit/core" "$out/core.sums"
  OC_MAC_ARCH=$arch go -C "$here/overlay/integration/mac-deps" run . libraries "$out/native" \
    --archives "$out/archives" --libs "$libs" --voice "$out/voice" --target-bun "$kit/bun"
  mv "$out/native/native" "$out/native/native.json" "$kit/"
  cmp "$out/native/bun" "$kit/bun"
  rm -rf "$out/native"
  tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go-rwx' -C "$kit" -cf - . | gzip -n > "$out/../$name.tar.gz"
  sha() { shasum -a 256 < "$1" | cut -d' ' -f1; }
  printf '{"%s":{"url":"","sha256":"%s","core_sha256":"%s","native_sha256":"%s","apple_sdk_build":"%s"}}\n' "$name" \
    "$(sha "$out/../$name.tar.gz")" "$(sha "$kit/core/SHA256SUMS")" "$(sha "$kit/native.json")" \
    "$(xcrun --sdk macosx --show-sdk-build-version)" > "$out/../$name.json"
  cat "$out/../$name.json"
}

action=${1:-}
shift || true
case "$action" in prepare|finish) "$action" "$@" ;; *) fail 'Usage: kit.sh prepare|finish, see the head of this file' ;; esac
