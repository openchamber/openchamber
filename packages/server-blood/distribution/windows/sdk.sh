#!/bin/bash
# Build the link directory from approved Microsoft SDK files and DLL exports.
set -euo pipefail
umask 077
[[ $# == 5 ]] || { echo 'sdk.sh ARCH INPUT REFERENCE.zip LINK CHECKS.zip' >&2; exit 2; }
case "$1" in
  arm64) machine=COFF-ARM64; crypto=libcrypto-3-arm64 ;;
  x64) machine=COFF-x86-64; crypto=libcrypto-3-x64 ;;
  *) exit 2 ;;
esac
src=$(realpath -e "$2")
here=$(cd "$(dirname "$0")" && pwd -P)
(cd "$src" && sha256sum --quiet --strict -c native.sha256)
for file in include/libocgittransport.h "dll/$1/"{ocgittransport,git2,sqlite3}.dll; do
  (cd "$src" && sha256sum "$file" | grep -Fxq -f - native.sha256) ||
    { echo "Missing native receipt for $file" >&2; exit 1; }
done
reference=$(realpath -e "$3")
out=$(realpath -m "$4")
checks=$(realpath -m "$5")
[[ ! -e $out && ! -L $4 && ! -e $checks && ! -L $5 ]]
echo "2e2a70539e48b4a839467021fe526cc88e38c41e7adb3d742586d3dcf33497d6  $reference" | sha256sum --strict -c -
tmp=$(mktemp -d "$(dirname "$out")/.sdk.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/link/lib" "$tmp/link/bin"
cp -R "$src/include" "$src/mingw" "$tmp/link/"
cp "$here/overlay/domains/ocdirlock/winfs.h" "$tmp/link/include/"
cd "$tmp"
# The archive digest covers the complete SDK. Use only the requested target
# from the Windows Kits Lib tree and the VC Tools runtime.
for dir in "$src"/{um,ucrt,vc}/"$1"; do
  for file in "$dir"/*.lib; do
    [[ -f $file ]] || continue
    name=${file##*/}
    [[ ! -e link/lib/${name,,} ]]
    cp "$file" "link/lib/${name,,}"
  done
done
for lib in kernel32 ntdll msvcrt ucrt vcruntime delayimp oldnames legacy_stdio_definitions icu; do
  llvm-readobj-18 --file-headers "link/lib/$lib.lib" > headers
  if [[ $lib == oldnames ]]; then
    # MSVC ships oldnames as import objects without a machine in their COFF header.
    grep -Eq '^Format: (COFF-x86-64|COFF-ARM64|COFF-ARM64EC|COFF-<unknown arch>)$' headers
  else
    grep -Eq "^Format: COFF-(import-file-)?${machine#COFF-}$" headers
  fi
done
cp link/lib/icu.lib link/lib/icuuc.lib
cp link/lib/icu.lib link/lib/icui18n.lib
# Use the UCRT math library and native Windows synchronization.
cp link/lib/ucrt.lib link/lib/m.lib
cp link/lib/synchronization.lib link/lib/pthread.lib
unzip -qq "$reference" server/server.exe 'data/espeak-ng-data/*'
for name in git2 "$crypto" libsodium-23 oc_kokoro ocgittransport onnxruntime \
    onnxruntime_providers_shared sherpa-onnx-c-api sqlite3; do
  file="server/$name.dll"
  cp "$src/dll/$1/$name.dll" "$file"
  llvm-readobj-18 --file-headers --coff-exports "$file" > exports
  grep -Fxq "Format: $machine" exports
  case "$name" in
    onnxruntime*) continue ;;
    "$crypto") lib=crypto ;;
    libsodium-23) lib=sodium ;;
    *) lib=$name ;;
  esac
  {
    printf 'LIBRARY %s.dll\nEXPORTS\n' "$name"
    # Zig's MinGW startup objects export these CRT symbols; they are not part
    # of the library API and must not replace UCRT imports in the import lib.
    sed -nE 's/^  Name: ([a-zA-Z_][a-zA-Z_0-9]*)$/  \1/p' exports |
      grep -Ev '^  (_CRT_INIT|__mingw_module_is_dll|atexit)$' | LC_ALL=C sort -u
  } > "$lib.def"
  grep -q '^  ' "$lib.def"
  [[ ! -e link/lib/$lib.lib ]]
  rust-lld -flavor link /lib "/machine:$1" "/def:$lib.def" "/out:link/lib/$lib.lib"
done
cp server/{sqlite3,git2,ocgittransport}.dll link/bin/
# The frozen server only supplies the system DLL allowlist. Never ship it.
go run "$here/checks.go"
bash "$here/check-kit.sh" "$1" link checks.zip
sha256sum checks.zip
mv -T checks.zip "$checks"
mv -T link "$out"
