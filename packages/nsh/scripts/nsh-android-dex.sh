#!/bin/sh
# Prints the nsh CLI an Android build runs (scripts/nsh, `--target android`).
#
# The pinned CLI packs the Java half of NSH's Android runtime from the
# files it ships (runtime/android/{dev,release}/classes.dex), built from
# nsh-platform-android's java/ as crates.io publishes it, while it builds
# the Rust half (libnsh.so) from the patched crates (patches/nsh). A patch
# to java/ never reached an app. This builds classes.dex from the patched
# java/ with the Android SDK's javac and d8 and makes a CLI home beside the
# pinned one, $OPENCHAMBER_NSH_HOME/nsh-<version>-dex/<revision>, with that
# file in both profiles: the same binary (a hard link, else a copy; the
# CLI finds its runtime next to where it runs) and links to everything
# else it ships. Homes with the same sources and tools share one directory.
#
#   ANDROID_HOME (or ANDROID_SDK_ROOT)  the SDK: platforms/android-*, build-tools/*/d8
#   JAVA_HOME or javac on PATH          a JDK 17
set -eu

package="$(cd "$(dirname "$0")/.." && pwd)"
home="${OPENCHAMBER_NSH_HOME:-$HOME/.openchamber-nsh}"
version="$(sed -n 's/^NSH_PINNED_VERSION=//p' "$package/scripts/nsh")"
cli="$(sh "$package/scripts/nsh-compiler.sh" "$home/nsh-$version/bin/nsh")"
cli="${cli%/bin/nsh}"
android="$(sed -n 's|^nsh-platform-android = { path = "\(.*\)" }$|\1|p' "$package/.cargo/config.toml" 2>/dev/null || true)"
if [ -z "$android" ] || [ ! -d "$android/java" ]; then
  echo "$cli/bin/nsh"
  exit 0
fi

sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$sdk" ]; then
  echo "nsh-android-dex.sh: set ANDROID_HOME: the Android runtime's Java is built from patches/nsh with the SDK's d8" >&2
  exit 1
fi
platform="$(ls -d "$sdk"/platforms/android-* | sort -V | tail -1)"
d8="$(ls "$sdk"/build-tools/*/d8 | sort -V | tail -1)"
javac="javac"
jar="jar"
if [ -n "${JAVA_HOME:-}" ]; then
  javac="$JAVA_HOME/bin/javac"
  jar="$JAVA_HOME/bin/jar"
fi

revision="$(
  {
    find "$android/java" -name '*.java' | LC_ALL=C sort | while read -r f; do
      printf '%s\n' "${f#"$android/"}"
      cat "$f"
    done
    printf '%s\n%s\n' "$(basename "$platform")" "$d8"
    [ "$cli" = "$home/nsh-$version" ] || printf '%s\n' "$cli"
    "$javac" -version 2>&1
  } | shasum -a 256 | cut -c1-24
)"
out="$home/nsh-$version-dex/$revision"

if [ ! -x "$out/bin/nsh" ]; then
  mkdir -p "$(dirname "$out")"
  work="$(mktemp -d "$(dirname "$out")/prepare.XXXXXX")"
  trap 'rm -rf "$work"' EXIT
  find "$android/java" -name '*.java' > "$work/sources"
  mkdir "$work/classes" "$work/dex"
  "$javac" -encoding UTF-8 -nowarn -source 17 -target 17 -classpath "$platform/android.jar" \
    -d "$work/classes" @"$work/sources" >&2
  "$jar" cf "$work/classes.jar" -C "$work/classes" .
  "$d8" --release --min-api 26 --lib "$platform/android.jar" --output "$work/dex" "$work/classes.jar" >&2
  [ -s "$work/dex/classes.dex" ] && [ ! -e "$work/dex/classes2.dex" ] || {
    echo "nsh-android-dex.sh: d8 did not give one classes.dex" >&2
    exit 1
  }

  # The CLI home: the binary, links to what it ships, the built dex.
  mkdir -p "$work/home/bin" "$work/home/runtime/android"
  ln "$cli/bin/nsh" "$work/home/bin/nsh" 2>/dev/null || cp "$cli/bin/nsh" "$work/home/bin/nsh"
  for entry in "$cli"/*; do
    name="$(basename "$entry")"
    [ "$name" = bin ] || [ "$name" = runtime ] || ln -s "$entry" "$work/home/$name"
  done
  for entry in "$cli"/runtime/*; do
    name="$(basename "$entry")"
    [ "$name" = android ] || ln -s "$entry" "$work/home/runtime/$name"
  done
  for profile in "$cli"/runtime/android/*; do
    name="$(basename "$profile")"
    mkdir "$work/home/runtime/android/$name"
    for entry in "$profile"/*; do
      [ "$(basename "$entry")" = classes.dex ] || ln -s "$entry" "$work/home/runtime/android/$name/"
    done
    cp "$work/dex/classes.dex" "$work/home/runtime/android/$name/classes.dex"
  done
  printf '%s\n' "$android/java" > "$work/home/DEX_SOURCE"

  # Published in one rename; a concurrent publisher of the same revision may win.
  [ -e "$out" ] || mv "$work/home" "$out"
  rm -rf "$work"
  trap - EXIT
fi
echo "$out/bin/nsh"
