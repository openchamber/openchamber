#!/usr/bin/env bash
# Assemble the raw Windows SDK directory used by sdk.sh on Linux x86_64.
#   native-sdk.sh x64|arm64 NEW-OUTPUT NEW-WORK [CACHE]
# The output follows collect-sdk.ps1: um, ucrt, vc, dll/<arch>, include,
# mingw, versions.txt and native.sha256.  Only official upstream sources are
# downloaded; each is checked against the pin below before it is used.
# VOICE_SOURCE must point to the pinned espeak/phon/sherpa tree used by
# kokoro.sh.  ICU_INCLUDE defaults to /usr/include/unicode (ICU 74.2).
# RUST_LLD must point to rust-lld; llvm-readobj-18 and go must be on PATH.
set -euo pipefail
umask 077
say() { echo "native-sdk: $*"; }
[[ $# == 3 || $# == 4 ]] || { echo 'native-sdk.sh x64|arm64 NEW-OUTPUT NEW-WORK [CACHE]' >&2; exit 2; }
arch=$1
case "$arch" in x64) xwin_arch=x86_64; xwin_dir=x86_64; host=x86_64-w64-mingw32; zig_triple=x86_64-windows-gnu; machine=x64; machine_coff=COFF-x86-64 ;; arm64) xwin_arch=aarch64; xwin_dir=aarch64; host=aarch64-w64-mingw32; zig_triple=aarch64-windows-gnu; machine=arm64; machine_coff=COFF-ARM64 ;; *) exit 2 ;; esac
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo 'Run on Linux x86_64' >&2; exit 1; }
out=$(realpath -m "$2")
work=$(realpath -m "$3")
cache=$(realpath -m "${4:-${OC_WINDOWS_CACHE:-$HOME/.cache/openchamber/windows-native}}")
[[ ! -e $out && ! -L $out && ! -e $work && ! -L $work ]]
here=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$here/../../../.." && pwd -P)
voice=${VOICE_SOURCE:?Set VOICE_SOURCE to the pinned espeak/phon/sherpa tree}
icu=${ICU_INCLUDE:-/usr/include/unicode}
rust_lld=${RUST_LLD:?Set RUST_LLD to the rust-lld executable}
readobj=llvm-readobj-18
command -v "$readobj" >/dev/null || { echo "Missing $readobj in PATH" >&2; exit 1; }
command -v go >/dev/null || { echo 'Missing go in PATH' >&2; exit 1; }
[[ -x $rust_lld && -f $icu/uvernum.h ]]
mkdir -p "$cache" "$work" "$out"

fetch() { # URL FILE SHA256
  local url=$1 file=$cache/$2 sha=$3
  if [[ ! -s $file ]]; then
    curl --fail --silent --show-error --location --retry 3 --proto =https --proto-redir =https -o "$file.part.$$" "$url"
    mv "$file.part.$$" "$file"
  fi
  printf '%s  %s\n' "$sha" "$file" | sha256sum --strict --quiet -c -
}
fetch_sri() { # URL FILE BASE64-SHA512
  local url=$1 file=$cache/$2 sri=$3
  if [[ ! -s $file ]]; then
    curl --fail --silent --show-error --location --retry 3 --proto =https --proto-redir =https -o "$file.part.$$" "$url"
    mv "$file.part.$$" "$file"
  fi
  [[ $(openssl dgst -sha512 -binary "$file" | base64 -w 0) == "$sri" ]] || { echo "Checksum differs: $file" >&2; exit 1; }
}
fetch https://github.com/Jake-Shadle/xwin/releases/download/0.10.0/xwin-0.10.0-x86_64-unknown-linux-musl.tar.gz xwin.tar.gz d870eb4b2f390878af6da1ccd3cf321d22fcb72720984853b4be732ae597fc88
fetch https://ziglang.org/download/0.17.1/zig-x86_64-linux-0.17.1.tar.xz zig-0.17.1.tar.xz 3581863e3cbcfd0fce0efc682ce7e9e93da96668a977791d356a26d2a7e9b17a
fetch https://www.openssl.org/source/openssl-3.5.9.tar.gz openssl-3.5.9.tar.gz 603f5602e2eef00d77fbd429d34dcd5822bb301757a1bc9cdb24c670f1eb859a
fetch https://github.com/libgit2/libgit2/archive/refs/tags/v1.7.2.tar.gz libgit2-1.7.2.tar.gz de384e29d7efc9330c6cdb126ebf88342b5025d920dcb7c645defad85195ea7f
fetch https://github.com/jedisct1/libsodium/releases/download/1.0.18-RELEASE/libsodium-1.0.18.tar.gz libsodium-1.0.18.tar.gz 6f504490b342a4f8a4c4a02fc9b866cbef8622d5df4e5452b46be121e46636c1
fetch https://www.sqlite.org/2024/sqlite-amalgamation-3450100.zip sqlite-amalgamation-3450100.zip 5592243caf28b2cdef41e6ab58d25d653dfc53deded8450eb66072c929f030c4
fetch https://archive.ubuntu.com/ubuntu/pool/universe/m/mingw-w64/mingw-w64-common_11.0.1-3build1_all.deb mingw-w64-common.deb 4a42fd30fbc3838c58c929d8a4882682fc12408bb7a0e6cafa913c0f0a57c187
fetch_sri "https://registry.npmjs.org/$( [[ $arch == x64 ]] && echo sherpa-onnx-win-x64 || echo sherpa-onnx-win-arm64 )/-/$( [[ $arch == x64 ]] && echo sherpa-onnx-win-x64 || echo sherpa-onnx-win-arm64 )-2.0.4.tgz" "sherpa-onnx-win-$arch-2.0.4.tgz" "$([[ $arch == x64 ]] && echo 'Lf1A2KpglbuiGpGDZYmZmsCmo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g==' || echo 'kYLuNMj2Gl+smZhqwrxeVa1t+TyM4Q/flcQ05aAWgt9xZp82augzRZCOozrROZ+Ez/z4teI1d92KmNp5tB/lww==')"

export PATH="$(dirname "$rust_lld"):$PATH"
mkdir -p "$work/tools" "$work/bin" "$work/src" "$work/native"
mkdir -p "$work/tools/zig17" "$work/tools/xwin"
tar -xJf "$cache/zig-0.17.1.tar.xz" --strip-components=1 -C "$work/tools/zig17"
tar -xzf "$cache/xwin.tar.gz" --strip-components=1 -C "$work/tools/xwin"
zig17=$work/tools/zig17/zig

say unpack
say xwin
xwin=$work/tools/xwin/xwin
"$xwin" --accept-license --arch "$xwin_arch" --cache-dir "$cache/xwin-cache" --sdk-version 10.0.26100 --crt-version 14.44.17.14 download >/dev/null
rm -rf "$work/xwin-splat"
"$xwin" --accept-license --arch "$xwin_arch" --cache-dir "$cache/xwin-cache" --sdk-version 10.0.26100 --crt-version 14.44.17.14 splat --output "$work/xwin-splat" >/dev/null
for pair in um:sdk/lib/um ucrt:sdk/lib/ucrt vc:crt/lib; do
  kind=${pair%%:*}; rel=${pair#*:}
  mkdir -p "$work/raw-unpacked/$kind/$arch"
  find "$work/xwin-splat/$rel/$xwin_dir" -maxdepth 1 -iname '*.lib' -printf '%f\n' | tr 'A-Z' 'a-z' | LC_ALL=C sort -u |
    while IFS= read -r name; do
      src=$(find "$work/xwin-splat/$rel/$xwin_dir" -maxdepth 1 -iname "$name" | LC_ALL=C sort | head -1)
      cp -L "$src" "$work/raw-unpacked/$kind/$arch/$name"
    done
done

dpkg-deb -x "$cache/mingw-w64-common.deb" "$work/mingw-deb"
mkdir -p "$work/src/sqlite" "$work/src/openssl" "$work/src/git2" "$work/src/sodium"
unzip -q "$cache/sqlite-amalgamation-3450100.zip" -d "$work/src/sqlite"
tar -xzf "$cache/openssl-3.5.9.tar.gz" -C "$work/src/openssl" --strip-components=1
tar -xzf "$cache/libgit2-1.7.2.tar.gz" -C "$work/src/git2" --strip-components=1
tar -xzf "$cache/libsodium-1.0.18.tar.gz" -C "$work/src/sodium" --strip-components=1
mkdir -p "$work/sherpa"
tar -xzf "$cache/sherpa-onnx-win-$arch-2.0.4.tgz" -C "$work/sherpa"

# Small tool wrappers.  Zig supplies the target compiler, archives and linker.
cat > "$work/bin/windres" <<'EOF'
#!/bin/bash
out=""
prev=""
for a in "$@"; do
  if [[ $prev == "-o" ]]; then out=$a; fi
  prev=$a
done
[[ -n $out ]] || exit 2
here=$(cd "$(dirname "$0")" && pwd -P)
exec "$here/../tools/zig17/zig" cc -target __ZIG_TRIPLE__ -c -x c /dev/null -o "$out"
EOF
sed -i "s/__ZIG_TRIPLE__/$zig_triple/" "$work/bin/windres"
chmod 700 "$work/bin/windres"
for tool in cc ar ranlib; do
  cat > "$work/bin/zig-$tool" <<EOF
#!/bin/sh
case "$tool" in
  cc) exec "$zig17" cc -target $zig_triple "\$@" ;;
  ar) exec "$zig17" ar "\$@" ;;
  ranlib) exec "$zig17" ranlib "\$@" ;;
esac
EOF
  chmod 700 "$work/bin/zig-$tool"
done
for tool in strip nm objdump; do
  printf '#!/bin/sh\nexit 0\n' > "$work/bin/zig-$tool"
  chmod 700 "$work/bin/zig-$tool"
done
cat > "$work/bin/dlltool" <<EOF
#!/bin/bash
def=""; out=""
while [[ \$# -gt 0 ]]; do
  case "\$1" in
    -d) def=\$2; shift 2 ;;
    -l) out=\$2; shift 2 ;;
    *) shift ;;
  esac
done
[[ -n \$def && -n \$out ]] || exit 2
exec "$rust_lld" -flavor link /lib /machine:$machine "/def:\$def" "/out:\$out"
EOF
chmod 700 "$work/bin/dlltool"
for tool in gcc ar ranlib strip nm objdump dlltool; do
  case "$tool" in
    gcc) src=zig-cc ;;
    dlltool) src=dlltool ;;
    *) src=zig-$tool ;;
  esac
  ln -sf "$work/bin/$src" "$work/bin/$host-$tool"
done

# SQLite 3.45.1 with the compile options of the x64 kit.
say sqlite
mkdir -p "$work/native"
(cd "$work/src/sqlite/sqlite-amalgamation-3450100" && "$zig17" cc -target "$zig_triple" -O2 -shared -fno-sanitize=all \
  -DSQLITE_API=__declspec\(dllexport\) -DSQLITE_ENABLE_COLUMN_METADATA -DSQLITE_ENABLE_DBSTAT_VTAB \
  -DSQLITE_ENABLE_FTS3 -DSQLITE_ENABLE_FTS3_PARENTHESIS -DSQLITE_ENABLE_FTS4 -DSQLITE_ENABLE_FTS5 \
  -DSQLITE_ENABLE_MATH_FUNCTIONS -DSQLITE_ENABLE_RTREE -DSQLITE_ENABLE_STMTVTAB -DSQLITE_ENABLE_UNLOCK_NOTIFY \
  -DSQLITE_OMIT_LOAD_EXTENSION -DSQLITE_THREADSAFE=1 sqlite3.c -o "$work/native/sqlite3.dll")
rm -f "$work/native/sqlite3.pdb"

# libgit2 1.7.2, shared, WinHTTP, builtin regex and zlib.
say git2
sed -i 's/set(SRC_RC "git2.rc")/set(SRC_RC "")/' "$work/src/git2/src/libgit2/CMakeLists.txt"
# Disable the Linux-only librt probe in the extracted source.
awk 'BEGIN{skip=0} {
  if (skip==0 && $0 ~ /^check_library_exists\(rt clock_gettime/) { print "set(NEED_LIBRT 0)"; skip=1; next }
  if (skip==1 && $0 ~ /^if\(NEED_LIBRT\)/) { skip=2; next }
  if (skip==2) { if ($0 ~ /^endif\(\)/) skip=0; next }
  print
}' "$work/src/git2/src/CMakeLists.txt" > "$work/src/git2/src/CMakeLists.txt.new"
mv "$work/src/git2/src/CMakeLists.txt.new" "$work/src/git2/src/CMakeLists.txt"
PATH="$work/bin:$PATH" cmake -S "$work/src/git2" -B "$work/build-git2" \
  -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR="$([[ $arch == x64 ]] && echo AMD64 || echo ARM64)" \
  -DCMAKE_C_COMPILER="$work/bin/zig-cc" -DCMAKE_AR="$work/bin/zig-ar" -DCMAKE_RANLIB="$work/bin/zig-ranlib" \
  -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS=-fvisibility=hidden -DBUILD_SHARED_LIBS=ON \
  -DBUILD_CLI=OFF -DBUILD_TESTS=OFF -DBUILD_EXAMPLES=OFF -DUSE_HTTPS=WinHTTP -DUSE_SSH=OFF \
  -DREGEX_BACKEND=builtin -DUSE_BUNDLED_ZLIB=ON > "$work/git2-cmake.log" 2>&1 || { tail -60 "$work/git2-cmake.log" >&2; exit 1; }
PATH="$work/bin:$PATH" cmake --build "$work/build-git2" --target libgit2package -j4 >> "$work/git2-cmake.log" 2>&1 || { tail -60 "$work/git2-cmake.log" >&2; exit 1; }
cp "$work/build-git2/libgit2.dll" "$work/native/git2.dll"

# libsodium 1.0.18 with its own libtool build.
say sodium
mkdir -p "$work/build-sodium"
(cd "$work/build-sodium" && PATH="$work/bin:$PATH" CFLAGS="-fvisibility=hidden" CC="$work/bin/$host-gcc" AR="$work/bin/$host-ar" RANLIB="$work/bin/$host-ranlib" \
  STRIP="$work/bin/$host-strip" NM="$work/bin/$host-nm" DLLTOOL="$work/bin/$host-dlltool" \
  "$work/src/sodium/configure" --host="$host" --build=x86_64-pc-linux-gnu --enable-shared --disable-static --prefix="$work/sodium-inst" > "$work/sodium.log" 2>&1 && \
  make -j4 >> "$work/sodium.log" 2>&1 && make install >> "$work/sodium.log" 2>&1) || { tail -60 "$work/sodium.log" >&2; exit 1; }
cp "$work/sodium-inst/bin/libsodium-23.dll" "$work/native/libsodium-23.dll"

# OpenSSL 3.5.9.  The mingw64 configuration also builds the arm64 DLL; the
# upstream file name is renamed to the architecture-specific name.
say openssl
cat > "$work/bin/ossl-cc" <<EOF
#!/bin/bash
args=()
for a in "\$@"; do
  case "\$a" in -m64|-static-libgcc) ;; *) args+=("\$a") ;; esac
done
exec "$zig17" cc -target $zig_triple "\${args[@]}"
EOF
chmod 700 "$work/bin/ossl-cc"
cat > "$work/bin/ossl-ar" <<EOF
#!/bin/sh
exec "$zig17" ar "\$@"
EOF
chmod 700 "$work/bin/ossl-ar"
cat > "$work/bin/ossl-ranlib" <<EOF
#!/bin/sh
exec "$zig17" ranlib "\$@"
EOF
chmod 700 "$work/bin/ossl-ranlib"
mkdir -p "$work/build-openssl"
(cd "$work/build-openssl" && PATH="$work/bin:$PATH" "$work/src/openssl/Configure" mingw64 no-asm no-tests no-docs no-apps \
  --prefix="$work/openssl-inst" CC="$work/bin/ossl-cc" AR="$work/bin/ossl-ar" RANLIB="$work/bin/ossl-ranlib" > "$work/openssl.log" 2>&1 && \
  PATH="$work/bin:$PATH" make -j4 build_libs >> "$work/openssl.log" 2>&1) || { tail -60 "$work/openssl.log" >&2; exit 1; }
cp "$work/build-openssl/libcrypto-3-x64.dll" "$work/native/libcrypto-3-$arch.dll"

# Official sherpa-onnx 2.0.4 Windows package.
cp "$work/sherpa/package/sherpa-onnx-c-api.dll" "$work/sherpa/package/onnxruntime.dll" "$work/sherpa/package/onnxruntime_providers_shared.dll" "$work/native/"

# Bootstrap kit for build-transport.sh and kokoro.sh.
say bootstrap
boot=$work/bootstrap
mkdir -p "$boot/bin" "$boot/lib" "$boot/include/git2" "$boot/include/unicode"
cp "$work/native/sqlite3.dll" "$work/native/git2.dll" "$boot/bin/"
cp "$work/native/sherpa-onnx-c-api.dll" "$boot/bin/"
cp "$work/src/sqlite/sqlite-amalgamation-3450100/sqlite3.h" "$boot/include/"
cp "$work/src/git2/include/git2.h" "$boot/include/"
cp -R "$work/src/git2/include/git2/." "$boot/include/git2/"
cp "$work/build-git2/include/git2/experimental.h" "$boot/include/git2/experimental.h"
cp -R "$icu/." "$boot/include/unicode/"
ln -s "$work/mingw-deb/usr/share/mingw-w64/include" "$boot/mingw"
printf '%s\n' "$rust_lld" > "$boot/rust-lld.path"
for name in git2 sqlite3; do
  dll=$work/native/$name.dll
  "$readobj" --coff-exports "$dll" | sed -n 's/^  Name: //p' | LC_ALL=C sort -u > "$work/$name.exports"
  { echo "LIBRARY $name.dll"; echo EXPORTS; sed 's/^/  /' "$work/$name.exports"; } > "$work/$name.def"
  "$rust_lld" -flavor link /lib "/machine:$machine" "/def:$work/$name.def" "/out:$boot/lib/$name.lib"
done

# Transport from the current checkout, built twice to match the sealed recipe.
say transport
transport_env=(PATH="$work/bin:$work/tools/zig17:$PATH" GOMODCACHE="$work/gomod" GOCACHE="${OC_GO_CACHE:-$cache/gocache}")
if [[ $arch == arm64 ]]; then
  rm -rf "$work/transport-a" "$work/transport-b"
  env "${transport_env[@]}" bash "$here/build-transport.sh" arm64 "$boot" "$work/transport-a" > "$work/transport-a.log" 2>&1 || { tail -60 "$work/transport-a.log" >&2; exit 1; }
  env "${transport_env[@]}" bash "$here/build-transport.sh" arm64 "$boot" "$work/transport-b" > "$work/transport-b.log" 2>&1 || { tail -60 "$work/transport-b.log" >&2; exit 1; }
  cmp "$work/transport-a/SHA256SUMS" "$work/transport-b/SHA256SUMS"
  (cd "$work/transport-a" && sha256sum --strict --quiet -c SHA256SUMS)
  transport=$work/transport-a
else
  rm -rf "$work/transport-a"
  env "${transport_env[@]}" bash "$here/build-transport.sh" x64 "$boot" "$work/transport-a" > "$work/transport-a.log" 2>&1 || { tail -60 "$work/transport-a.log" >&2; exit 1; }
  transport=$work/transport-a
fi
cp "$transport/ocgittransport.dll" "$work/native/"

# Voice DLL from the pinned voice sources and the repository kokoro-ffi code.
say kokoro
env PATH="$work/tools/zig17:$PATH" bash "$here/kokoro.sh" "$arch" "$boot" "$voice" "$work/kokoro" "$cache/zig-0.17.1.tar.xz" > "$work/kokoro.log" 2>&1 || { tail -60 "$work/kokoro.log" >&2; exit 1; }
cp "$work/kokoro/oc_kokoro.dll" "$work/native/"

# Assemble the raw SDK receipt structure.
say raw-sdk
mkdir -p "$out/um/$arch" "$out/ucrt/$arch" "$out/vc/$arch" "$out/dll/$arch" "$out/include/sherpa-onnx/c-api"
cp "$work/raw-unpacked/um/$arch/"*.lib "$out/um/$arch/"
cp "$work/raw-unpacked/ucrt/$arch/"*.lib "$out/ucrt/$arch/"
cp "$work/raw-unpacked/vc/$arch/"*.lib "$out/vc/$arch/"
cp "$work/native/"*.dll "$out/dll/$arch/"
cp -R "$work/mingw-deb/usr/share/mingw-w64/include" "$out/mingw"
cp "$work/src/sqlite/sqlite-amalgamation-3450100/sqlite3.h" "$out/include/"
cp "$work/src/git2/include/git2.h" "$out/include/"
mkdir -p "$out/include/git2"
cp -R "$work/src/git2/include/git2/." "$out/include/git2/"
cp "$work/build-git2/include/git2/experimental.h" "$out/include/git2/experimental.h"
cp -R "$icu" "$out/include/unicode"
mkdir -p "$out/include/openssl"
cp "$work/src/openssl/include/openssl/"*.h "$out/include/openssl/"
cp "$work/build-openssl/include/openssl/"*.h "$out/include/openssl/"
cp "$voice/sherpa/sherpa-onnx/c-api/c-api.h" "$out/include/sherpa-onnx/c-api/c-api.h"
cp "$repo/packages/server-blood/integration/git-live-sdk/server-signals.h" "$out/include/server-signals.h"
cp "$repo/packages/server-blood/distribution/windows/overlay/domains/ocdirlock/winfs.h" "$out/include/winfs.h"
cp "$transport/libocgittransport.h" "$out/include/libocgittransport.h"
printf 'Windows SDK 10.0.26100\nMSVC 14.44.17.14\n' > "$out/versions.txt"
(cd "$out" && find . -type f ! -name native.sha256 -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sed 's#  \./#  #' > native.sha256)
echo "raw Windows $arch SDK in $out"
