#!/usr/bin/env bash
# Compile the two programs of the native CLI into an existing private directory.
set -euo pipefail
umask 077
here=$(realpath "$(dirname "$0")")
out=$(realpath -e "${1:?private build directory}")
for name in openchamber-native oc-cli-commands; do [[ ! -e $out/$name && ! -L $out/$name ]]; done
version=$(jq -er '.version' "$here/../../../../package.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+([-+][a-zA-Z0-9.+-]+)?$ ]]
# A release kit brings its own library. Without one, take the system's.
sodium=()
if [[ -n ${OC_NATIVE_PREFIX:-} ]]; then
  for dir in "$OC_NATIVE_PREFIX"/lib "$OC_NATIVE_PREFIX"/lib/*-linux-gnu; do
    if [[ -e $dir/libsodium.so ]]; then sodium=("$dir/libsodium.so"); fi
  done
fi
if (( ! ${#sodium[@]} )); then
  sodium=(-lsodium)
  if [[ $(gcc -print-file-name=libsodium.so) == libsodium.so ]]; then sodium=(-l:libsodium.so.23); fi
fi
gcc -O2 -Wall -Wextra -Werror "-DOC_VERSION=\"$version\"" "$here/cli.c" \
  "${sodium[@]}" '-Wl,-rpath,$ORIGIN/../lib' -o "$out/openchamber-native"
bash "$here/../cli-commands/build.sh" "$out"
