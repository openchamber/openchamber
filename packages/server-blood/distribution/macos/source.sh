#!/bin/bash
# Use a completed OFF package and the pinned dependency kit from the same lane.
# No server build, package installation or server process on the Linux side.
set -euo pipefail
umask 077
[[ $# == 3 ]] || { echo 'source.sh CHECKOUT FULL-BUILD NEW-OUTPUT' >&2; exit 2; }
src=$(realpath -e "$1")
full=$(realpath -e "$2")
deps=$full/../linux-x64-v2
here=$(cd "$(dirname "$0")" && pwd -P)
out=$(realpath -m "$3")
[[ ! -e $out && ! -L $3 ]]
temp=$(mktemp -d "$(dirname "$out")/.mac-source.XXXXXXXX")
trap 'rm -rf "$temp"' EXIT
bwrap --die-with-parent --unshare-all --new-session --clearenv \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --dev /dev --proc /proc --tmpfs /tmp --dir /tmp/home --dir /cache \
  --setenv HOME /tmp/home --setenv PATH /tools:/usr/bin:/bin --setenv LC_ALL C \
  --ro-bind "$src/packages/server-blood" /src --ro-bind "$src/package.json" /package.json \
  --ro-bind "$here" /mac --ro-bind "$full/pkg" /image --ro-bind "$full/ui/ui-dist.sha256" /ui.sha256 \
  --ro-bind "$full/../lane/tools/bun-1.4.5/bun" /tools/bun \
  --ro-bind "$deps/blood/pkgs" /pkgs --ro-bind "$deps/sdk/include" /sdk --ro-bind "$deps/voice" /voice \
  --bind "$temp" /output --chdir /src \
  bash -eu -o pipefail <<'SH'
export work=/tmp/opencode/oc-dist.mac/packages/server-blood account=1 server=$PWD
export TMPDIR=/tmp/opencode OC_BUILD_CACHE=/cache
mkdir -p "$work/.blood/pkgs" "$work/include"
bash distribution/sources.sh "$work" account
cp -R integration/{native-workflow-host,native-npm-owner,startup-discovery} "$work/integration/"
cp workspace.blood package.lock isolated.sh profile-guard.mjs live-noexec.c.in "$work/"
cp /package.json "$work/../../"
cp -R /sdk/. "$work/include/"
cp integration/kokoro-ffi/native/{frontend.hpp,sherpa.cpp} integration/git-live-sdk/server-signals.h "$work/include/"
while read -r hash; do
  cp -R "/pkgs/$hash" "$work/.blood/pkgs/"
done < <(sed -n 's/.*hash: "blake3:\([0-9a-f]*\)".*/\1/p' package.lock | sort -u)
bun --no-install --no-env-file distribution/shell-pins.mjs "$work" /image/dist /ui.sha256
OC_GO_SOURCES_ONLY=1 source distribution/go.sh
bash /mac/prepare.sh "$work" /pkgs /image /package.json /output/source
SH
mv -T "$temp/source" "$out"
