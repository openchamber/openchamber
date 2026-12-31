#!/usr/bin/env bash
set -euo pipefail
lib=${1:?Pass the library output directory}
cc=(clang)
cxx=(g++)
if [[ -n ${2:-} ]]; then
  target=(--target=aarch64-linux-gnu --sysroot="$2" --gcc-toolchain="$2/usr")
  cc=(clang-18 "${target[@]}")
  cxx=(clang++-18 "${target[@]}")
fi
# Only synchronous phonemization needs to be linked. Keep the same relative
# source paths for compiler diagnostics embedded in the pinned libraries.
es=espeak-ng-ed530aa113046142eb5115cf2fc9157854d0ffe1/src
sed -e 's/^#cmakedefine01 HAVE_MKSTEMP/#define HAVE_MKSTEMP 1/' \
    -e 's/^#cmakedefine01 \(.*\)/#define \1 0/' -e 's/${PROJECT_VERSION}/1.52.0.1/' \
    "$es/libespeak-ng/config.h.in" > config.h
mapfile -t units < <(sed -n '/^add_library(espeak-ng$/,/^)/s/^  \([a-z0-9_]*\.c\)$/\1/p' "$es/libespeak-ng/CMakeLists.txt")
"${cc[@]}" -std=gnu11 -O2 -fPIC -fwrapv -DLIBESPEAK_NG_EXPORT=1 -I. -I"$es/include" -I"$es/ucd-tools/src/include" \
    -shared -Wl,-z,defs "${units[@]/#/$es/libespeak-ng/}" \
    "$es"/ucd-tools/src/{case,categories,ctype,proplist,scripts,tostring}.c -lm -o "$lib/liboc_espeak.so"
"${cxx[@]}" -std=c++17 -O2 -fPIC -shared -Wl,-z,defs -Wl,-rpath,'$ORIGIN' -I"$es/include" \
    phon/src/{c-api,phonemize,shared}.cpp -L"$lib" -loc_espeak -o "$lib/liboc_piper.so"
