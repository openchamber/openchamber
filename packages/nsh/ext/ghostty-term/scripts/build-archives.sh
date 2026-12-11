#!/bin/bash
# Builds libghostty-vt, the terminal engine `ghostty-term` links, as one static
# archive per target. Run by hand on an arm64 Mac; no build ever calls it, and
# it never downloads: `fetch-inputs.sh` gets what it needs.
#
#   build-archives.sh --inputs <dir> --work <empty dir> --out <empty dir> <target>...
#   build-archives.sh ... all
#
# <inputs> holds the files named in `inputs.sha256` and `packages.txt`, beside
# this script, which are checked before they are used. <work> gets everything the build writes,
# caches included; delete it afterwards. <out> gets:
#
#   <target>/libghostty-vt.a (ghostty-vt-static.lib on Windows), manifest.json
#   <target>.log     what Zig said
#   licenses/        the licenses of what is linked in
#   archives.lock    the lines for `../archives.lock`
#   status.tsv       one line per target: ok, failed or stopped
#   SHA256SUMS
#
# Zig runs in a sandbox with no network and no writes outside <work>. The
# archives of Apple targets need Xcode with that platform's SDK; the others
# need nothing. No Android NDK and no Windows SDK: see `simd` below.
set -u -o pipefail

HERE=$(cd "$(dirname "$0")" && pwd -P)
GHOSTTY_COMMIT=83fb95624b0439ee660c2679b43b38c8b63769cd
GHOSTTY_VERSION=1.4.0-main+83fb956
ZIG_VERSION=0.17.0
ZIG_ARCHIVE=zig-aarch64-macos-0.17.0.tar.xz
GHOSTTY_ARCHIVE=libghostty-vt-source.tar.gz
# No images and no program-supplied glyphs: the terminal draws neither, and
# both decode what any program prints.
VT_FEATURES=-kitty-graphics,-glyph-protocol
ALL="aarch64-apple-darwin x86_64-apple-darwin aarch64-apple-ios aarch64-apple-ios-sim
x86_64-unknown-linux-gnu aarch64-unknown-linux-gnu wasm32-unknown-unknown
x86_64-pc-windows-msvc aarch64-pc-windows-msvc
aarch64-linux-android armv7-linux-androideabi x86_64-linux-android"

die() { echo "build-archives: $*" >&2; exit 2; }

# Cargo's target name to Zig's.
zig_target() {
  case $1 in
    aarch64-apple-darwin) echo aarch64-macos ;;
    x86_64-apple-darwin) echo x86_64-macos ;;
    aarch64-apple-ios) echo aarch64-ios ;;
    aarch64-apple-ios-sim) echo aarch64-ios-simulator ;;
    x86_64-unknown-linux-gnu) echo x86_64-linux-gnu ;;
    aarch64-unknown-linux-gnu) echo aarch64-linux-gnu ;;
    wasm32-unknown-unknown) echo wasm32-freestanding ;;
    x86_64-pc-windows-msvc) echo x86_64-windows-msvc ;;
    aarch64-pc-windows-msvc) echo aarch64-windows-msvc ;;
    aarch64-linux-android) echo aarch64-linux-android ;;
    armv7-linux-androideabi) echo arm-linux-androideabi ;;
    x86_64-linux-android) echo x86_64-linux-android ;;
    *) return 1 ;;
  esac
}

# The SIMD paths are C++, which wants the platform's C headers. Zig carries
# none for Windows (MSVC), Android or a page, so those go without.
simd() {
  case $1 in
    *-apple-* | *-linux-gnu) echo true ;;
    *) echo false ;;
  esac
}

archive_name() {
  case $1 in
    *-windows-*) echo ghostty-vt-static.lib ;;
    *) echo libghostty-vt.a ;;
  esac
}

sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

INPUTS= WORK= OUT=
while [ $# -gt 0 ]; do
  case $1 in
    --inputs | --work | --out)
      [ $# -ge 2 ] || die "$1 needs a directory"
      case $1 in --inputs) INPUTS=$2 ;; --work) WORK=$2 ;; --out) OUT=$2 ;; esac
      shift 2 ;;
    -*) die "unknown option $1" ;;
    *) break ;;
  esac
done
[ -n "$INPUTS" ] && [ -n "$WORK" ] && [ -n "$OUT" ] && [ $# -gt 0 ] ||
  die "usage: build-archives.sh --inputs <dir> --work <dir> --out <dir> <target>...|all"
[ "$(uname -s)-$(uname -m)" = Darwin-arm64 ] || die "runs on an arm64 Mac only"
[ "$1" = all ] && set -- $ALL
for target in "$@"; do zig_target "$target" >/dev/null || die "unknown target $target"; done

INPUTS=$(cd "$INPUTS" && pwd -P) || die "no inputs directory"
for dir in "$WORK" "$OUT"; do
  mkdir -p "$dir" || die "cannot make $dir"
  [ -z "$(ls -A "$dir")" ] || die "$dir is not empty"
done
WORK=$(cd "$WORK" && pwd -P)
OUT=$(cd "$OUT" && pwd -P)

(cd "$INPUTS" && shasum -a 256 -c "$HERE/inputs.sha256") || die "an input is missing or is not the pinned file"

mkdir -p "$WORK"/{home,tmp,bin,zig,src,cache,global/p,prefix}
tar -xf "$INPUTS/$ZIG_ARCHIVE" -C "$WORK/zig" --strip-components 1 || die "cannot unpack Zig"
tar -xf "$INPUTS/$GHOSTTY_ARCHIVE" -C "$WORK/src" --strip-components 1 || die "cannot unpack Ghostty"
(cd "$WORK/src" && patch -p1 -s) <"$HERE/static-archive.patch" || die "static-archive.patch does not apply"
# Ghostty's libsystem_override.sh calls a bare `mktemp -d`, which on macOS
# ignores TMPDIR.
cat >"$WORK/bin/mktemp" <<'SHIM'
#!/bin/sh
exec /usr/bin/mktemp -d "$TMPDIR/XXXXXXXX"
SHIM
chmod +x "$WORK/bin/mktemp"

PROFILE='(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (subpath (param "WORK")) (subpath "/dev"))'
# ZERO_AR_DATE: Apple's archive tools write no dates, so a rebuild can be
# compared byte for byte.
boxed() {
  env -i PATH="$WORK/bin:/usr/bin:/bin:/usr/sbin:/sbin" HOME="$WORK/home" TMPDIR="$WORK/tmp" \
    XDG_CACHE_HOME="$WORK/home/.cache" ZIG_GLOBAL_CACHE_DIR="$WORK/global" ZERO_AR_DATE=1 LC_ALL=C \
    ${DEVELOPER_DIR:+DEVELOPER_DIR="$DEVELOPER_DIR"} \
    /usr/bin/sandbox-exec -D "WORK=$WORK" -p "$PROFILE" "$@"
}

# The sandbox must refuse, by name: "connection refused" would mean it let it out.
{
  echo "\$ nc -z 127.0.0.1 1"; boxed /usr/bin/nc -v -z 127.0.0.1 1
  echo "\$ touch $OUT/written"; boxed /usr/bin/touch "$OUT/written"
} >"$OUT/sandbox.log" 2>&1
[ "$(grep -c 'Operation not permitted' "$OUT/sandbox.log")" = 2 ] && [ ! -e "$OUT/written" ] ||
  die "the sandbox does not hold: $(cat "$OUT/sandbox.log")"
[ "$(boxed "$WORK/zig/zig" version)" = $ZIG_VERSION ] || die "Zig is not $ZIG_VERSION"

# A package is named by the hash of its contents, which Zig works out anew.
while read -r name; do
  file=$INPUTS/packages/$name.tar.gz
  [ "$(cd "$WORK" && boxed env ZIG_GLOBAL_CACHE_DIR="$WORK/verify" "$WORK/zig/zig" fetch "$file" 2>/dev/null)" = "$name" ] ||
    die "the package $name is missing or is not the pinned one"
  cp "$file" "$WORK/global/p/" || die "cannot copy the package $name"
done <"$HERE/packages.txt"

mkdir "$OUT/licenses"
cp "$WORK/src/LICENSE" "$OUT/licenses/ghostty.txt" &&
  cp "$WORK/zig/LICENSE" "$OUT/licenses/zig.txt" &&
  tar -xOf "$INPUTS"/packages/N-V-__8AAGmZhABbsPJLfbqrh6JTHsXhY6qCaLAQyx25e0XE.tar.gz '*/LICENSE-BSD3' >"$OUT/licenses/highway.txt" &&
  tar -xOf "$INPUTS"/packages/uucode-*.tar.gz '*/LICENSE.md' >"$OUT/licenses/uucode.txt" &&
  cp "$HERE/simdutf-LICENSE.txt" "$OUT/licenses/simdutf.txt" || die "a license is missing"

CURRENT=
record() { printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" >>"$OUT/status.tsv"; }
stopped() {
  [ -n "$CURRENT" ] && record "$CURRENT" stopped - "$1"
  for target in "${LEFT[@]+"${LEFT[@]}"}"; do record "$target" stopped - "$1"; done
  exit 130
}
trap 'stopped "by a signal"' INT TERM HUP
printf 'target\tstatus\tseconds\tdetail\n' >"$OUT/status.tsv"

build() {
  local target=$1 zig args name prefix built dest sdk=none
  zig=$(zig_target "$target")
  name=$(archive_name "$target")
  prefix=$WORK/prefix/$target
  args=(build -Demit-lib-vt=true -Doptimize=ReleaseFast "-Dsimd=$(simd "$target")"
    "-Dtarget=$zig" -Dcpu=baseline "-Dvt-features=$VT_FEATURES" "-Dversion-string=$GHOSTTY_VERSION"
    -Dapp-runtime=none -Demit-xcframework=false -Demit-themes=false)
  (cd "$WORK/src" && boxed /usr/bin/time -l "$WORK/zig/zig" "${args[@]}" -j"${JOBS:-2}" --color off \
    --prefix "$prefix" --cache-dir "$WORK/cache") >"$OUT/$target.log" 2>&1 || return 1
  built=$prefix/lib/$name
  [ -s "$built" ] && grep -qa ghostty_terminal_vt_write "$built" ||
    { echo "no archive with Ghostty's functions in it" >>"$OUT/$target.log"; return 1; }
  case $target in
    *-ios) sdk=iphoneos ;; *-ios-sim) sdk=iphonesimulator ;; *-darwin) sdk=macosx ;;
  esac
  [ $sdk = none ] || sdk="$sdk $(boxed xcrun --sdk $sdk --show-sdk-version 2>/dev/null)"
  dest=$OUT/$target
  mkdir "$dest" && cp "$built" "$dest/$name" || return 1
  cat >"$dest/manifest.json" <<JSON || return 1
{
  "target": "$target",
  "file": "$name",
  "sha256": "$(sha "$dest/$name")",
  "bytes": $(stat -f %z "$dest/$name"),
  "ghostty": { "commit": "$GHOSTTY_COMMIT", "version": "$GHOSTTY_VERSION", "sourceSha256": "$(sha "$INPUTS/$GHOSTTY_ARCHIVE")", "patchSha256": "$(sha "$HERE/static-archive.patch")" },
  "zig": { "version": "$ZIG_VERSION", "archiveSha256": "$(sha "$INPUTS/$ZIG_ARCHIVE")", "arguments": "${args[*]}" },
  "sdk": "$sdk",
  "licenses": { "Ghostty": "MIT", "Zig standard library and compiler runtime": "MIT", "uucode": "MIT"$([ "$(simd "$target")" = true ] && echo ', "simdutf": "MIT", "highway": "BSD-3-Clause"') }
}
JSON
}

echo "# target sha256 bytes" >"$OUT/archives.lock"
failed=0
LEFT=("$@")
for target in "$@"; do
  CURRENT=$target
  LEFT=("${LEFT[@]:1}")
  start=$(date +%s)
  echo "build-archives: $target"
  if build "$target"; then
    file=$OUT/$target/$(archive_name "$target")
    echo "$target $(sha "$file") $(stat -f %z "$file")" >>"$OUT/archives.lock"
    record "$target" ok $(($(date +%s) - start)) "$(sha "$file")"
  else
    failed=1
    rm -rf "${OUT:?}/$target"
    record "$target" failed $(($(date +%s) - start)) "$target.log"
  fi
  CURRENT=
done
(cd "$OUT" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 shasum -a 256 >SHA256SUMS)
cat "$OUT/status.tsv"
exit $failed
