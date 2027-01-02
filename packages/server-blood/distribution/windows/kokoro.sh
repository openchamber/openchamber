#!/bin/bash
# Build oc_kokoro.dll for Windows x64 or arm64 from the checkout's kokoro-ffi sources and
# the pinned piper-phonemize/eSpeak voice sources, with the pinned Zig toolchain.
set -euo pipefail
umask 077
if [[ $# == 5 && ( $1 == x64 || $1 == arm64 ) ]]; then arch=$1; shift; else arch=x64; fi
[[ $# == 4 ]] || { echo 'kokoro.sh [x64|arm64] KIT VOICE-SOURCE NEW-OUTPUT-DIR ZIG-TARBALL' >&2; exit 2; }
case "$arch" in
  x64) native_target=x86_64-windows-gnu; machine=COFF-x86-64; lld_machine=x64 ;;
  arm64) native_target=aarch64-windows-gnu; machine=COFF-ARM64; lld_machine=arm64 ;;
  *) exit 2 ;;
esac
kit=$(realpath -e "$1")
voice=$(realpath -e "$2")
out=$(realpath -m "$3")
zig_tar=$(realpath -e "$4")
here=$(cd "$(dirname "$0")" && pwd -P)
root=$(realpath -e "$here/../..")
[[ ! -e $out && ! -L $3 ]]
echo '3581863e3cbcfd0fce0efc682ce7e9e93da96668a977791d356a26d2a7e9b17a  '"$zig_tar" | sha256sum --strict --quiet -c -
for tool in llvm-readobj-18; do
  command -v "$tool" >/dev/null || { echo "Missing $tool in PATH" >&2; exit 1; }
done
if [[ $arch == x64 ]]; then
  command -v x86_64-w64-mingw32-dlltool >/dev/null || { echo "Missing x86_64-w64-mingw32-dlltool in PATH" >&2; exit 1; }
fi
lld=$(cat "$kit/rust-lld.path")
[[ -x $lld ]]
es_name=espeak-ng-ed530aa113046142eb5115cf2fc9157854d0ffe1
[[ -d $voice/$es_name/src && -d $voice/phon/src ]]
es=$voice/$es_name/src
tmp=$(mktemp -d "$(dirname "$out")/.kokoro.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
cd "$voice"
manifest() { find "$1" -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum; }
manifest "$es_name/src" > "$tmp/espeak.sha256"
manifest phon/src > "$tmp/phon.sha256"
echo "1d4c83967a7c5054e84446360a21d5a33fc3feef05b9f2e9f4c857cbc30911e8  $tmp/espeak.sha256" | sha256sum --strict --quiet -c -
echo "94af108efdf70695bb666f4d04d1d5b3670fe2c7f4cdd1091e6c2a237230d70a  $tmp/phon.sha256" | sha256sum --strict --quiet -c -
mkdir "$tmp/zig"
tar -xJf "$zig_tar" --strip-components=1 -C "$tmp/zig"
zig=$tmp/zig/zig
build=$tmp/build
mkdir -p "$build/obj" "$tmp/out"
sed -e 's/^#cmakedefine01 HAVE_MKSTEMP/#define HAVE_MKSTEMP 0/' \
    -e 's/^#cmakedefine01 \(.*\)/#define \1 0/' -e 's/${PROJECT_VERSION}/1.52.0.1/' \
    "$es/libespeak-ng/config.h.in" > "$build/config.h"
mapfile -t units < <(sed -n '/^add_library(espeak-ng$/,/^)/s/^  \([a-z0-9_]*\.c\)$/\1/p' "$es/libespeak-ng/CMakeLists.txt")
for unit in "${units[@]}"; do
  "$zig" cc -target $native_target -O2 -fwrapv -DLIBESPEAK_NG_EXPORT=1 \
    -I"$build" -I"$es/include" -I"$es/include/compat" -I"$es/ucd-tools/src/include" \
    -c "$es/libespeak-ng/$unit" -o "$build/obj/$unit.o"
done
for unit in case categories ctype proplist scripts tostring; do
  "$zig" cc -target $native_target -O2 -fwrapv -DLIBESPEAK_NG_EXPORT=1 \
    -I"$build" -I"$es/include" -I"$es/include/compat" -I"$es/ucd-tools/src/include" \
    -c "$es/ucd-tools/src/$unit.c" -o "$build/obj/ucd-$unit.o"
done
for unit in c-api phonemize shared; do
  "$zig" c++ -target $native_target -std=c++17 -O2 -DLIBESPEAK_NG_EXPORT=1 \
    -I"$build" -I"$es/include" -I"$es/include/compat" -I"$es/ucd-tools/src/include" \
    -c "$voice/phon/src/$unit.cpp" -o "$build/obj/phon-$unit.o"
done
"$zig" c++ -target $native_target -std=c++17 -O2 -DU_DISABLE_RENAMING=1 \
  -I"$root/integration/kokoro-ffi/native" -I"$voice" -I"$voice/sherpa" -I"$kit/include" \
  -c "$root/integration/kokoro-ffi/native/sherpa.cpp" -o "$build/obj/sherpa.o"
llvm-readobj-18 --coff-exports "$kit/bin/sherpa-onnx-c-api.dll" > "$build/sherpa.exports"
{
  echo 'LIBRARY sherpa-onnx-c-api.dll'
  echo EXPORTS
  sed -nE 's/^  Name: ([a-zA-Z_][a-zA-Z_0-9]*)$/  \1/p' "$build/sherpa.exports" | LC_ALL=C sort -u
} > "$build/sherpa.def"
if [[ $arch == x64 ]]; then
  x86_64-w64-mingw32-dlltool -d "$build/sherpa.def" -l "$build/libsherpa.a"
else
  "$lld" -flavor link /lib "/machine:$lld_machine" "/def:$build/sherpa.def" "/out:$build/libsherpa.a"
fi
{
  echo 'LIBRARY icu.dll'
  echo EXPORTS
  for sym in u_getIntPropertyValue u_isUWhiteSpace u_strToUTF8WithSub ucnv_close ucnv_open ucnv_toUChars; do echo "  $sym"; done
} > "$build/icu.def"
if [[ $arch == x64 ]]; then
  x86_64-w64-mingw32-dlltool -d "$build/icu.def" -l "$build/libicu.a"
else
  "$lld" -flavor link /lib "/machine:$lld_machine" "/def:$build/icu.def" "/out:$build/libicu.a"
fi
"$zig" c++ -target $native_target -shared -o "$tmp/out/oc_kokoro.dll" \
  "$build"/obj/*.o -L"$build" -lsherpa -licu -lshlwapi -lbcrypt
llvm-readobj-18 --file-headers "$tmp/out/oc_kokoro.dll" | grep -Fxq "Format: $machine"
llvm-readobj-18 --coff-exports "$tmp/out/oc_kokoro.dll" > "$build/exports"
required=$(sed -n 's/.*= "\(oc_kokoro_[a-z0-9_]*\)".*/\1/p' "$root/server/sherpa_native.blood" | LC_ALL=C sort -u)
[[ -n $required ]]
{
  echo 'LIBRARY oc_kokoro.dll'
  echo EXPORTS
  for sym in $required; do
    grep -Fxq "  Name: $sym" "$build/exports" || { echo "Missing export: $sym" >&2; exit 1; }
    echo "  $sym"
  done
} > "$build/kokoro.def"
"$lld" -flavor link /lib "/machine:$lld_machine" "/def:$build/kokoro.def" "/out:$tmp/out/oc_kokoro.lib"
rm -f "$tmp/out/oc_kokoro.pdb" "$tmp/out/common.c.lib"
(cd "$tmp/out" && sha256sum oc_kokoro.dll oc_kokoro.lib > SHA256SUMS)
mv -T "$tmp/out" "$out"
cat "$out/SHA256SUMS"
