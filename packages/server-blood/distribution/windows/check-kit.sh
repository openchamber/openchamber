#!/bin/bash
# Check both the prebuilt SDK and the output of sdk.sh before linking a server.
set -euo pipefail
umask 077
[[ $# == 3 || $# == 4 ]] || { echo 'check-kit.sh ARCH LINK CHECKS.zip [PRODUCER-OUTPUT]' >&2; exit 2; }
case "$1" in
  x64) machine=COFF-x86-64 ;;
  arm64) machine=COFF-ARM64 ;;
  *) exit 2 ;;
esac
here=$(realpath -e "$(dirname "$0")")
kit=$(realpath -e "$2")
checks=$(realpath -e "$3")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [[ $# == 4 ]]; then
  # Before approving the SDK, compare all three files with one Machines build.
  (cd "$4" && sha256sum libocgittransport.h ocgittransport.dll ocgittransport.lib | cmp - SHA256SUMS)
  cmp "$4/libocgittransport.h" "$kit/include/libocgittransport.h"
  cmp "$4/ocgittransport.lib" "$kit/lib/ocgittransport.lib"
  cmp "$4/ocgittransport.dll" "$kit/bin/ocgittransport.dll"
fi
cd "$tmp"
[[ -f $kit/lib/delayimp.lib ]] || { echo 'The kit has no delayimp.lib, which openchamber.node needs. Build it again with kit.sh.' >&2; exit 1; }
unzip -p "$checks" server/ocgittransport.dll > ocgittransport.dll
cmp ocgittransport.dll "$kit/bin/ocgittransport.dll"
llvm-readobj-18 --file-headers --coff-exports ocgittransport.dll > exports
grep -Fxq "Format: $machine" exports
{
  echo 'LIBRARY ocgittransport.dll'
  echo EXPORTS
  sed -nE 's/^  Name: ([a-zA-Z_][a-zA-Z_0-9]*)$/  \1/p' exports | LC_ALL=C sort -u
} > transport.def
bash "$here/check-git-abi.sh" "$1" "$kit" transport.def
bash "$here/check-transport.sh" transport.def "$kit/include/libocgittransport.h"
rust-lld -flavor link /lib "/machine:$1" /def:transport.def /out:ocgittransport.lib
cmp ocgittransport.lib "$kit/lib/ocgittransport.lib"
