#!/bin/sh
# Takes the real-window screenshots of the screens (chat, settings) on macOS,
# light and dark, at 1440x900, converted to sRGB next to the React ones in
# units/<screen>. See snapshot.sh for why the conversion.
#
#   packages/nsh/scripts/screens.sh
set -eu

here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"
mkdir -p units/chat units/settings
"$here/scripts/nsh" test snapshots/screens/screens.snapshot.test.tsx --target macos
for png in units/chat/macos.*.png units/settings/macos.*.png; do
  sips --matchTo '/System/Library/ColorSync/Profiles/sRGB Profile.icc' "$png" > /dev/null
done
ls -l units/chat/macos.*.png units/settings/macos.*.png
