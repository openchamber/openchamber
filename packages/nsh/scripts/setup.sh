#!/bin/sh
# Installs the pinned NSH release for this machine into
# $OPENCHAMBER_NSH_HOME (default ~/.openchamber-nsh), checking its SHA-256.
# It never touches ~/.nsh or ~/.local/bin. Safe to run again.
set -eu

version=0.9.0
home="${OPENCHAMBER_NSH_HOME:-$HOME/.openchamber-nsh}"
dir="$home/nsh-$version"

if [ -x "$dir/bin/nsh" ]; then
  echo "nsh $version already installed: $dir"
  exit 0
fi

case "$(uname -s)/$(uname -m)" in
  Darwin/arm64) platform=macos-arm64 ;;
  Darwin/x86_64) platform=macos-x86_64 ;;
  Linux/x86_64) platform=linux-x86_64 ;;
  Linux/aarch64 | Linux/arm64) platform=linux-arm64 ;;
  MINGW64_NT-*/x86_64) platform=windows-x86_64 ;;
  *) echo "no prebuilt NSH for $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac

case "$platform" in
  windows-*) asset="nsh-$platform.zip" ;;
  *) asset="nsh-$platform.tar.gz" ;;
esac
url="https://github.com/longbridge/nsh/releases/download/v$version/$asset"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "Downloading $url"
curl -fsSL "$url" -o "$work/$asset"
curl -fsSL "$url.sha256" -o "$work/$asset.sha256"
(cd "$work" && shasum -a 256 -c "$asset.sha256" > /dev/null)
case "$asset" in
  *.zip) unzip -q "$work/$asset" -d "$work" ;;
  *) tar -xzf "$work/$asset" -C "$work" ;;
esac
mkdir -p "$home"
mv "$work/nsh" "$dir"
echo "Installed $("$dir/bin/nsh" --version) to $dir"
