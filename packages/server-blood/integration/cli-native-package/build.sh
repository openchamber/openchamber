#!/usr/bin/env bash
# Compile the two programs of the native CLI into an existing private directory.
set -euo pipefail
umask 077
here=$(realpath "$(dirname "$0")")
out=$(realpath -e "${1:?private build directory}")
for name in openchamber-native oc-cli-commands; do [[ ! -e $out/$name && ! -L $out/$name ]]; done
version=$(jq -er '.version' "$here/../../../../package.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+([-+][a-zA-Z0-9.+-]+)?$ ]]
sodium=-lsodium
if [[ -z ${OC_KIT_TOOLCHAIN:-} && $(gcc -print-file-name=libsodium.so) == libsodium.so ]]; then sodium=-l:libsodium.so.23; fi
gcc -O2 -Wall -Wextra -Werror "-DOC_VERSION=\"$version\"" "$here/cli.c" \
  "$sodium" '-Wl,-rpath,$ORIGIN/../lib' -o "$out/openchamber-native"
bash "$here/../cli-commands/build.sh" "$out"
