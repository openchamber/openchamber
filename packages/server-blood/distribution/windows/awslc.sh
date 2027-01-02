#!/usr/bin/env bash
# Build the AWS-LC of domains/occrypt for Windows from its pinned source, on Linux.
#
#   awslc.sh PACKAGE-CACHE x64|arm64 [--check]
#
# --check builds nothing. It fails and names the command when the cache has none or one built another way.
#
# The published x64 archive needs the static CRT of Visual Studio, which a frozen
# kit does not have, and there is none for arm64. Zig brings the headers and the
# compiler for both. Downloads are kept in the user's cache.
set -euo pipefail
umask 077
pkgs=$(realpath -m "${1:?package cache}") arch=${2:?x64 or arm64}
here=$(cd "$(dirname "$0")" && pwd -P)
case "$arch" in
  x64) cpu=AMD64 triple=x86_64-windows-gnu ;;
  arm64) cpu=ARM64 triple=aarch64-windows-gnu ;;
  *) echo 'Expected x64 or arm64' >&2; exit 2 ;;
esac
manifest=$here/../../domains/occrypt/package.blood
hash=$(sed -n "/target: \"windows-$arch\"/,/}/s/.*sha256: \"\([0-9a-f]*\)\".*/\1/p" "$manifest")
source=$(sed -n "/target: \"windows-$arch\"/,/}/s/.*url: \"\([^\"]*\)\".*/\1/p" "$manifest")
[[ ${#hash} == 64 ]]
# Both targets come from the same source, so the directory says which one it is, and how it was built.
compat=$(cat "$here/awslc.sh" "$here/awslc-compat.c" "$here/../awslc.sh" | sha256sum | cut -d' ' -f1)
# A second run waits for the first and finds its result.
if [[ ${3:-} != --check ]]; then
  mkdir -p "$pkgs/native"
  exec 9> "$pkgs/native/.windows.lock"
  flock 9
fi
if [[ -s $pkgs/native/$hash/.archive-sha256 ]]; then
  if [[ $(<"$pkgs/native/$hash/target") != "$arch" ]]; then
    echo "$pkgs already has AWS-LC for the other Windows target" >&2
    exit 1
  fi
  [[ ! -s $pkgs/native/$hash/compat || $(<"$pkgs/native/$hash/compat") != "$compat" ]] || exit 0
fi
if [[ ${3:-} == --check ]]; then
  printf 'The AWS-LC in this package cache is missing or out of date. Run once, with network:\n  bash %q %q %s\n' "$here/awslc.sh" "$pkgs" "$arch" >&2
  exit 1
fi
cache=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/awslc
mkdir -p "$cache" "$pkgs/native"
work=$(mktemp -d "${TMPDIR:-/tmp}/awslc.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
get() {
  local file=$cache/$1
  if [[ ! -s $file ]]; then
    curl --fail --silent --show-error --location --retry 3 --proto =https -o "$work/download" "$3"
    mv "$work/download" "$file"
  fi
  echo "$2  $file" | sha256sum --strict --quiet -c -
}
get aws-lc.tar.gz "$hash" "$source"
get zig-0.17.1.tar.xz 3581863e3cbcfd0fce0efc682ce7e9e93da96668a977791d356a26d2a7e9b17a \
  https://ziglang.org/download/0.17.1/zig-x86_64-linux-0.17.1.tar.xz
get nasm-2.16.01.deb 22eede0f2dd62343b0298182f62f7485704fe02f166395b02c92a8883377e0b3 \
  https://archive.ubuntu.com/ubuntu/pool/universe/n/nasm/nasm_2.16.01-1build1_amd64.deb
mkdir "$work"/{source,zig,bin,cache}
tar -xzf "$cache/aws-lc.tar.gz" --no-same-owner --strip-components=1 -C "$work/source"
tar -xJf "$cache/zig-0.17.1.tar.xz" --no-same-owner --strip-components=1 -C "$work/zig"
dpkg-deb -x "$cache/nasm-2.16.01.deb" "$work/nasm"
# The published archives share one header set with prefixed names.
bash "$here/../awslc.sh" "$work" linux-x64
headers=$(echo "$work"/native/*/include)
export ZIG_GLOBAL_CACHE_DIR=$work/cache ZIG_LOCAL_CACHE_DIR=$work/cache
for tool in cc c++; do
  printf '#!/bin/sh\nexec %q %s -target %s -D__USE_MINGW_ANSI_STDIO=0 "$@"\n' "$work/zig/zig" "$tool" "$triple" > "$work/bin/$tool"
done
for tool in ar ranlib; do printf '#!/bin/sh\nexec %q %s "$@"\n' "$work/zig/zig" "$tool" > "$work/bin/$tool"; done
chmod 700 "$work/bin"/*
bin=$work/bin
{
  cmake -S "$work/source" -B "$work/build" -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=$cpu \
    -DCMAKE_C_COMPILER="$bin/cc" -DCMAKE_CXX_COMPILER="$bin/c++" -DCMAKE_ASM_COMPILER="$bin/cc" \
    -DCMAKE_AR="$bin/ar" -DCMAKE_RANLIB="$bin/ranlib" -DNASM_EXECUTABLE="$work/nasm/usr/bin/nasm" \
    -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
    -DBUILD_TESTING=OFF -DBUILD_TOOL=OFF -DBUILD_LIBSSL=ON -DDISABLE_CPU_JITTER_ENTROPY=ON \
    -DGENERATE_RUST_BINDINGS=OFF -DBORINGSSL_PREFIX=anomaly_awslc -DBORINGSSL_PREFIX_HEADERS="$headers"
  cmake --build "$work/build" --target crypto ssl -j"$(nproc)"
} > "$work/log" 2>&1 || { tail -40 "$work/log" >&2; exit 1; }
"$bin/cc" -O2 -c "$here/awslc-compat.c" -o "$work/awslc-compat.obj"
"$bin/ar" rs "$work/build/crypto/libcrypto.a" "$work/awslc-compat.obj" 2>/dev/null
part=$(mktemp -d "$pkgs/native/.part.XXXXXXXX")
trap 'rm -rf -- "$work" "$part"' EXIT
mkdir "$part/lib"
cp -R "$headers" "$part/include"
cp -R "$headers/../licenses" "$part/licenses"
cp "$work/build/crypto/libcrypto.a" "$part/lib/anomaly_awslc_crypto.lib"
cp "$work/build/ssl/libssl.a" "$part/lib/anomaly_awslc_ssl.lib"
printf '%s\n' "$arch" > "$part/target"
printf '%s\n' "$compat" > "$part/compat"
printf '%s\n' "$hash" > "$part/.archive-sha256"
[[ ! -e $pkgs/native/$hash ]] || mv -T "$pkgs/native/$hash" "$work/replaced"
mv -T "$part" "$pkgs/native/$hash"
