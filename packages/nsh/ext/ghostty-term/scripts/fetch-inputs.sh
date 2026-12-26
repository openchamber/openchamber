#!/bin/bash
# Downloads what `build-archives.sh` builds from into <dir>, and compiles
# nothing: Zig, Ghostty's source, and the Zig packages Ghostty names. The
# packages are the same for every target.
#
#   fetch-inputs.sh <dir>
set -eu -o pipefail

HERE=$(cd "$(dirname "$0")" && pwd -P)
[ $# = 1 ] || { echo "usage: fetch-inputs.sh <dir>" >&2; exit 2; }
mkdir -p "$1/packages"
DIR=$(cd "$1" && pwd -P)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

curl -sSfL -o "$DIR/zig-aarch64-macos-0.17.0.tar.xz" https://ziglang.org/download/0.17.0/zig-aarch64-macos-0.17.0.tar.xz
curl -sSfL -o "$DIR/libghostty-vt-source.tar.gz" https://tip.files.ghostty.org/83fb95624b0439ee660c2679b43b38c8b63769cd/libghostty-vt-source.tar.gz
# Before anything from them runs.
(cd "$DIR" && shasum -a 256 -c "$HERE/inputs.sha256")

mkdir "$TMP/zig" "$TMP/global"
tar -xf "$DIR/zig-aarch64-macos-0.17.0.tar.xz" -C "$TMP/zig" --strip-components 1
cd "$TMP"
# arocc's GitHub mirror: Ghostty names codeberg.org, which left DNS for a while.
for url in \
  https://deps.files.ghostty.org/uucode-ea62149739404a73c202b48a33bf6dd2af4bd9b0.tar.gz \
  https://deps.files.ghostty.org/highway-66486a10623fa0d72fe91260f96c892e41aceb06.tar.gz \
  https://deps.files.ghostty.org/zlib-1220fed0c74e1019b3ee29edae2051788b080cd96e90d56836eea857b0b966742efb.tar.gz \
  https://deps.files.ghostty.org/wuffs-7411f488fe2e2c205c3d3b3d28638b7356522930.tar.gz \
  https://deps.files.ghostty.org/pixels-12207ff340169c7d40c570b4b6a97db614fe47e0d83b5801a932dcd44917424c8806.tar.gz \
  git+https://github.com/Vexu/arocc#d0c8c4d9c55daa7ef6e40cf0f630a5b5e900989b \
  https://deps.files.ghostty.org/translate_c-02ff0c523fb92a38939b04d0145c4a9602a74d56.tar.gz; do
  ZIG_GLOBAL_CACHE_DIR="$TMP/global" "$TMP/zig/zig" fetch "$url"
done
while read -r name; do
  file=$TMP/global/p/$name.tar.gz
  # Zig 0.17's `fetch` of a URL stores the archive's own top directory inside
  # the package, which then is not what its name says: take it out.
  # `build-archives.sh` checks every package against its name.
  mkdir "$TMP/unpacked"
  tar -xf "$file" -C "$TMP/unpacked"
  inside=("$TMP/unpacked/$name"/*)
  if [ ${#inside[@]} = 1 ] && [ -d "${inside[0]}" ]; then
    mkdir "$TMP/unpacked/plain"
    mv "${inside[0]}" "$TMP/unpacked/plain/$name"
    # Newer macOS keeps each file's attributes in a file of its own beside it, and then the hash is another one.
    tar --no-xattrs --no-mac-metadata -czf "$file" -C "$TMP/unpacked/plain" "$name"
  fi
  cp "$file" "$DIR/packages/"
  rm -rf "$TMP/unpacked"
done <"$HERE/packages.txt"
echo "fetch-inputs: all there"
