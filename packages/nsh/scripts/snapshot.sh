#!/bin/sh
# Takes the real-window screenshots of a unit on macOS and converts them to
# sRGB, next to the React ones in units/<unit>.
#
#   packages/nsh/scripts/snapshot.sh <unit>
#
# Runs snapshots/ui/<unit>.snapshot.test.tsx on the macOS development host
# (--target macos: real AppKit windows, in the background, the keyboard stays
# with whatever app has it). The host writes its PNGs in the display's wide
# gamut (a BT.2020 profile); read raw, those values look washed out next to
# Chromium's sRGB, so they are converted to sRGB before anyone compares them.
set -eu

here="$(cd "$(dirname "$0")/.." && pwd)"
unit="${1:?usage: snapshot.sh <unit>}"

cd "$here"
"$here/scripts/nsh" test "snapshots/ui/$unit.snapshot.test.tsx" --target macos
for png in "units/$unit"/macos.*.png; do
  sips --matchTo '/System/Library/ColorSync/Profiles/sRGB Profile.icc' "$png" > /dev/null
done
echo "units/$unit: $(ls "units/$unit"/macos.*.png | tr '\n' ' ')"
