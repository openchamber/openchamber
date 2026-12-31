#!/usr/bin/env bash
# Offline CPU decoder from anomalyco/transcribe.cpp, including its pinned ggml.
set -euo pipefail
export LC_ALL=C
source_dir=$(realpath -e "${1:?Expected transcribe.cpp source}")
sdk=$(realpath -m "${2:?Expected a new SDK directory}")
[[ $(uname -sm) == 'Linux x86_64' && ! -e $sdk ]]
cd "$source_dir"
inputs=(include src ggml/include ggml/src)
[[ -z $(find "${inputs[@]}" ! -type f ! -type d -print -quit) ]]
digest=$(find "${inputs[@]}" -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum)
[[ ${digest%% *} == 779e53fc2f2cffc409dccfd89aff57b7a8b5c6b89ed22c49757393d745e72e4e ]] || {
  echo 'Expected transcribe.cpp e5570b1e4584eacfb075d245366dc22a940e0f6e' >&2
  exit 1
}
objects=$(mktemp -d)
trap 'rm -rf "$objects"' EXIT
export objects
sed -e 's/@GGML_VERSION@/1.1.0/' -e 's/@GGML_BUILD_COMMIT@/2ca32666/' \
  -e 's/@GGML_VERSION_MAJOR@/1/' -e 's/@GGML_VERSION_MINOR@/1/' -e 's/@GGML_VERSION_PATCH@/0/' \
  ggml/src/ggml-version.h.in > "$objects/ggml-version.h"

# Keep ggml inside the decoder. Only the C API crosses the adapter boundary.
compile() {
  local file=$1
  local compiler=(g++ -std=c++17)
  if [[ $file == *.c ]]; then compiler=(gcc -std=gnu11 -D_GNU_SOURCE); fi
  "${compiler[@]}" -fPIC -O2 -march="$arch" -DNDEBUG -pthread -Iinclude -Isrc \
    -Iggml/include -Iggml/src -Iggml/src/ggml-cpu -I"$objects" -DGGML_USE_CPU -DGGML_USE_LLAMAFILE \
    -DTRANSCRIBE_BUILD '-DTRANSCRIBE_COMMIT="e5570b1e4584eacfb075d245366dc22a940e0f6e"' \
    -DMINIZ_NO_INFLATE_APIS -DMINIZ_NO_STDIO -DMINIZ_NO_TIME -DMINIZ_NO_ZLIB_COMPATIBLE_NAMES \
    -c "$file" -o "$objects/$arch/${file//\//_}.o"
}
export -f compile
{
  awk '/^add_library\(transcribe$/{active=1;next} active && /^\)/{exit}
       active && /^    [a-z].*\.c(pp)?$/{print "src/"$1}' src/CMakeLists.txt
  printf '%s\n' ggml/src/*.{cpp,c} ggml/src/ggml-cpu/*.{cpp,c} \
    ggml/src/ggml-cpu/{amx,tiled,llamafile}/*.cpp ggml/src/ggml-cpu/arch/x86/{quants.c,repack.cpp}
} > "$objects/sources"
# glibc selects the optimized image only when the CPU and OS support v3.
# Older loaders and machines without AVX keep the baseline implementation.
export arch
for arch in x86-64 x86-64-v3; do
  mkdir "$objects/$arch"
  xargs -P "${NIX_BUILD_CORES:-3}" -n1 bash -c 'compile "$1"' _ < "$objects/sources"
  g++ -shared -pthread -Wl,-z,defs "$objects/$arch"/*.o -ldl -o "$objects/$arch/libtranscribe.so"
done
mkdir -p "$sdk/lib/glibc-hwcaps/x86-64-v3" "$sdk/include/transcribe"
install -m 755 "$objects/x86-64/libtranscribe.so" "$sdk/lib/"
install -m 755 "$objects/x86-64-v3/libtranscribe.so" "$sdk/lib/glibc-hwcaps/x86-64-v3/"
install -m 644 include/transcribe.h "$sdk/include/transcribe/"
