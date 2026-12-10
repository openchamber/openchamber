#!/bin/sh
# Run the D to O window tests under one heavy-run ticket.
set -eu
cd "$(dirname "$0")/.."
manifest=units/primitives-b.differences.json
tests=$(node -e 'const {units} = require("./" + process.argv[1]); console.log([...new Set(units.map(unit => unit.snapshot ?? unit.id))].join("\n"));' "$manifest")
failed=0
for unit in $tests; do
  if ! ./scripts/nsh test "snapshots/ui/$unit.snapshot.test.tsx" --target macos; then
    failed=1
  fi
done
units=$(node -e 'console.log(require("./" + process.argv[1]).units.map(unit => unit.id).join("\n"))' "$manifest")
for unit in $units; do
  for scheme in light dark; do
    shot="units/$unit/macos.$scheme.png"
    if [ ! -s "$shot" ]; then
      echo "Missing window capture: $shot" >&2
      failed=1
    elif ! sips --matchTo '/System/Library/ColorSync/Profiles/sRGB Profile.icc' "$shot" >/dev/null; then
      failed=1
    fi
  done
done
exit "$failed"
