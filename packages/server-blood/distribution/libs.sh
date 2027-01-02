#!/usr/bin/env bash
# Fetch the shared libraries a release ships, built by conda-forge for systems
# older than ours: glibc 2.17 on Linux, macOS 11 on Macs. Runs on Linux.
#
#   libs.sh linux-x64|linux-arm64|darwin-x64|darwin-arm64 NEW-DIRECTORY [NEW-TOOLCHAIN-DIRECTORY]
#
# The directory gets include/, lib/, licenses/ and a versions file. A toolchain
# directory, Linux only, gets the glibc 2.28 sysroot and the GCC 14 C++ headers.
# glibc 2.28 is the floor of the Node 24 that older versions of the app ran on.
set -euo pipefail
umask 077
export LC_ALL=C
target=${1:?target}
out=$(realpath -m "${2:?new directory}")
toolchain=${3:+$(realpath -m "$3")}
here=$(dirname "$(realpath "$0")")
[[ ! -e $out && ( -z $toolchain || ( $target == linux-* && ! -e $toolchain ) ) ]]
grep -q "^$target " "$here/libs.lock" || { echo "Unknown target: $target" >&2; exit 2; }
cache=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/libs
case $target in *-arm64) arch=aarch64 ;; *) arch=x86_64 ;; esac
work=$(mktemp -d "$out.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$cache" "$work/out"/{include,lib,licenses} "$work/toolchain/gcc/$arch-linux-gnu/14"
while read -r row kind hash url; do
  [[ $row == "$target" && ( $kind != toolchain || -n $toolchain ) ]] || continue
  name=${url##*/}
  file=$cache/$hash-$name
  if [[ ! -s $file ]]; then
    curl --proto '=https' --proto-redir '=https' --retry 3 --max-filesize 60000000 -fsSL "$url" -o "$work/$name"
    printf '%s  %s\n' "$hash" "$work/$name" | sha256sum --strict --quiet -c -
    mv "$work/$name" "$file"
  fi
  printf '%s  %s\n' "$hash" "$file" | sha256sum --strict --quiet -c -
  tree=$work/$name.d
  mkdir -p "$tree/zip"
  unzip -q "$file" -d "$tree/zip"
  for part in "$tree"/zip/{pkg,info}-*.tar.zst; do zstd -dcq "$part" | tar -xf - --no-same-owner -C "$tree"; done
  mkdir "$work/out/licenses/${name%.conda}"
  if [[ -d $tree/info/licenses ]]; then cp -R "$tree/info/licenses/." "$work/out/licenses/${name%.conda}/"; fi
  if [[ $kind == toolchain ]]; then
    if [[ -d $tree/lib/gcc ]]; then
      # Clang takes a GCC directory whose name is its version.
      cp -R "$tree"/lib/gcc/*-conda-linux-gnu/*/. "$work/toolchain/gcc/$arch-linux-gnu/14/"
    else
      cp -R "$tree/$arch-conda-linux-gnu/sysroot" "$work/toolchain/"
    fi
    continue
  fi
  echo "$kind $(sed -E "s/^$kind-([0-9.]+)-.*/\1/" <<< "$name")" >> "$work/out/versions"
  # Only what the release links or loads. The rest of a package is its tools.
  case $kind in
    openssl) libs=(libcrypto libssl) heads=(openssl) ;;
    libgit2) libs=(libgit2) heads=(git2 git2.h) ;;
    libssh2) libs=(libssh2) heads=() ;;
    libsodium) libs=(libsodium) heads=(sodium sodium.h) ;;
    icu) libs=(libicudata libicui18n libicuuc) heads=(unicode) ;;
    # macOS brings its own SQLite, and the kit for it has always used that one.
    libsqlite) if [[ $target == darwin-* ]]; then continue; fi; libs=(libsqlite3) heads=(sqlite3.h sqlite3ext.h) ;;
    pcre2) libs=(libpcre2-8) heads=() ;;
    libzlib) libs=(libz) heads=() ;;
    libiconv) libs=(libiconv) heads=() ;;
    libgcc) libs=(libgcc_s) heads=() ;;
    libstdcxx) libs=(libstdc++) heads=() ;;
    *) echo "Unexpected package: $name" >&2; exit 1 ;;
  esac
  for head in "${heads[@]}"; do cp -R "$tree/include/$head" "$work/out/include/"; done
  for lib in "${libs[@]}"; do cp -P "$tree/lib/$lib".* "$work/out/lib/"; done
done < "$here/libs.lock"
if [[ $target == linux-* ]]; then
  # Programs link the C++ and GCC runtime of the toolchain and load these newer ones.
  rm -f "$work/out/lib"/lib{stdc++,gcc_s}.so
  while read -r file; do
    # The launcher names the library directory, and packaging refuses other paths.
    if readelf -d "$file" | grep -Eq '\((RPATH|RUNPATH)\)'; then patchelf --remove-rpath "$file"; fi
  done < <(find "$work/out/lib" -type f -name '*.so.*')
fi
if [[ -n $toolchain ]]; then
  gcc=$work/toolchain/gcc/$arch-linux-gnu/14
  [[ -s $gcc/crtbeginS.o && -d $gcc/include/c++ && -d $work/toolchain/sysroot/usr/include/linux ]]
  # Programs of the sysroot, its locales and manuals are not needed to compile.
  rm -rf "$work/toolchain/sysroot"/{etc,sbin} "$work/toolchain/sysroot/usr"/{bin,sbin,share,libexec}
  echo "$arch" > "$work/toolchain/arch"
  mv -T --no-clobber "$work/toolchain" "$toolchain"
fi
mv -T --no-clobber "$work/out" "$out"
[[ ! -e $work/out ]]
