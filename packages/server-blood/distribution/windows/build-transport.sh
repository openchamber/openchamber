#!/bin/bash
# Build the Windows transport and both sides of its ABI from one checkout.
set -euo pipefail
umask 077
[[ $# == 3 ]] || { echo 'build-transport.sh x64|arm64 KIT OUTPUT' >&2; exit 2; }
case "$1" in
  x64) arch=amd64; compiler=x86_64-w64-mingw32-gcc-posix; machine=COFF-x86-64 ;;
  arm64) arch=arm64; compiler='zig cc -target aarch64-windows-gnu'; machine=COFF-ARM64 ;;
  *) exit 2 ;;
esac
here=$(realpath -e "$(dirname "$0")")
kit=$(realpath -e "$2")
out=$(realpath -m "$3")
[[ ! -e $out && ! -L $3 && -f $kit/lib/git2.lib ]]
# Move checks the managed database with the same SQLite shipped in the target KIT.
for file in include/sqlite3.h lib/sqlite3.lib bin/sqlite3.dll; do
  [[ -f $kit/$file ]] || { echo "Missing target KIT file: $file" >&2; exit 1; }
done
tmp=$(mktemp -d "$(dirname "$out")/.transport.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
export LC_ALL=C GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOTELEMETRY=off
cd "$tmp"
bash "$here/transport-source.sh" module
mkdir native
# Expose only libgit2 and SQLite. A bootstrap kit can contain an older transport.
ln -s "$kit/include/git2" "$kit/include/git2.h" "$kit/include/sqlite3.h" module/
ldflags='-s -w -buildid='
if [[ $1 == x64 ]]; then
  ldflags+=' -extldflags=-Wl,--no-insert-timestamp'
fi
GOOS=windows GOARCH=$arch CGO_ENABLED=1 CC="$compiler" \
  CGO_LDFLAGS="\"$kit/lib/git2.lib\" \"$kit/lib/sqlite3.lib\"" \
  go -C module build -mod=readonly -trimpath -tags netgo -buildvcs=false -buildmode=c-shared \
    -ldflags="$ldflags" -o ../native/ocgittransport.dll .
cd native
mv ocgittransport.h libocgittransport.h
if [[ $1 == arm64 ]]; then
  # Zig's Windows GNU linker does not accept --no-insert-timestamp; clear the
  # COFF TimeDateStamp instead so two passes produce the same bytes.
  le=$(od -An -tu4 -j 60 -N 4 ocgittransport.dll | tr -d ' \n')
  [[ -n $le ]]
  printf '\0\0\0\0' | dd of=ocgittransport.dll bs=1 seek=$((le + 8)) conv=notrunc status=none
fi
llvm-readobj-18 --file-headers --coff-exports ocgittransport.dll > ../exports
grep -Fxq "Format: $machine" ../exports
sed -nE 's/^  Name: ([a-zA-Z_][a-zA-Z_0-9]*)$/  \1/p' ../exports > ../symbols
bash "$here/check-transport.sh" ../symbols libocgittransport.h
ln -s "$kit/mingw" ../mingw
ln -s native ../include
bash "$here/check-git-abi.sh" "$1" "$tmp" ../symbols
{ echo 'LIBRARY ocgittransport.dll'; echo EXPORTS; sort -u ../symbols; } > ../transport.def
if [[ -f $kit/rust-lld.path ]]; then
  "$(cat "$kit/rust-lld.path")" -flavor link /lib "/machine:$1" /def:../transport.def /out:ocgittransport.lib
else
  llvm-lib-18 /nologo "/machine:$1" /def:../transport.def /out:ocgittransport.lib
fi
sha256sum libocgittransport.h ocgittransport.dll ocgittransport.lib > SHA256SUMS
mv -T "$tmp/native" "$out"
