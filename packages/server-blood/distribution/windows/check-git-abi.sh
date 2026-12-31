#!/bin/bash
# A PE export names the function but cannot distinguish one- and three-argument push.
set -euo pipefail
case "$1" in
  x64) arch=amd64; target=x86_64 ;;
  arm64) arch=arm64; target=aarch64 ;;
  *) exit 2 ;;
esac
server=$(realpath -e "$(dirname "$0")/../../server")
tmp=$(mktemp -d .git-abi.XXXXXXXX)
trap 'rm -rf "$tmp"' EXIT
GOOS=windows GOARCH=$arch CGO_ENABLED=1 CC=clang-18 \
  go tool cgo -objdir "$tmp" -exportheader "$tmp/current.h" -- \
    "--target=$target-w64-windows-gnu" -isystem "$2/mingw" \
    "$server/git_fetch.go" "$server/git_ssh.go"
grep -E '^extern [[:alnum:]_]+ oc_rpc_' "$tmp/current.h" > "$tmp/rpc.h"
while read -r name; do
  grep -Fxq "  $name" "$3" || { echo "ocgittransport.dll lacks $name" >&2; exit 1; }
  printf 'static __typeof__(%s) *check_%s = &%s;\n' "$name" "$name" "$name"
done < <(sed -E 's/^extern [[:alnum:]_]+ (oc_rpc_[[:alnum:]_]+)\(.*/\1/' "$tmp/rpc.h") > "$tmp/required.c"
cat "$tmp/rpc.h" >> "$tmp/required.c"
clang-18 "--target=$target-w64-windows-gnu" -isystem "$2/mingw" -I"$2/include" \
  -include libocgittransport.h -fsyntax-only "$tmp/required.c"
