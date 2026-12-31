#!/usr/bin/env bash
# Compile both halves of the native CLI into an existing private directory.
set -euo pipefail
umask 077
here=$(realpath "$(dirname "$0")")
out=$(realpath -e "${1:?private build directory}")
for name in openchamber-native oc-session-cli; do [[ ! -e $out/$name && ! -L $out/$name ]]; done
version=$(jq -er '.version' "$here/../../../../package.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+([-+][a-zA-Z0-9.+-]+)?$ ]]
sodium=-lsodium
if [[ $(gcc -print-file-name=libsodium.so) == libsodium.so ]]; then sodium=-l:libsodium.so.23; fi
gcc -O2 -Wall -Wextra -Werror "-DOC_VERSION=\"$version\"" "$here/cli.c" \
  "$sodium" '-Wl,-rpath,$ORIGIN/../lib' -o "$out/openchamber-native"
go=$(command -v go || echo /usr/local/go/bin/go)
cd "$here/../cli-native-session"
CGO_ENABLED=0 GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOTELEMETRY=off \
  GO111MODULE=off "$go" build -p 1 -buildvcs=false -trimpath -o "$out/oc-session-cli" .
