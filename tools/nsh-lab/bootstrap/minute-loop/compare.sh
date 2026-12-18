#!/bin/bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
[[ $# == 3 && $1 == /* && $2 == /* && $3 == /* ]] || exit 2
app=$(realpath -e "$1")
original=$(realpath -e "$2")
root=$(realpath -e "$3")
rebuilt=$root/build-private/target/release/examples/live_bundle
description=$app/.nsh/rust-describe/description.json
output=$root/comparison-private
mkdir "$output"
printf '%s  %s\n' 9cb95400102bbc701d96dbdf673928b668940a9f1dde2d27bac1b72c49107f61 "$original" cfb2d8c9f62b98e97d63d9d567e8344a872e8d9457e06d8da62c0079e049e2ce "$description" | sha256sum -c
printf '%s  %s\n' \
  077d7106ebae3a84515118cb49c938d5f2911fe124005d1ec890b006822504d8 "$here/form-entry.tsx" \
  2266c2e2fbf04683fb948eafcf591b6c9ce7db6c4534a12b850653b08908c1df "$app/src/ui/form-dock.tsx" \
  46413464b7c3185d9149ce9d71ddec4534cedc5925842d52f276b54dcc61df4f "$app/nsh.json" \
  588f0970d0107cdcaf3e69a144250c02e49453742bc6898e44c7b7b90df7494c "$app/harness/fixtures/form-dock.tsx" \
  912f7a68679ae0665653ced7184faf8c7fdaf019a5ec66a545feaa622a53ac8a "$app/src/ui/form-dock.states.ts" \
  c17ecc1d222db9223f1b64e0c965acf5c07ab9b619cfe0147b9ad346dd1eb78a "$app/gallery.tsx" | sha256sum -c
sha256sum "$original" "$rebuilt" > "$output/engines.sha256"
python3 -B - "$app/src/ui/form-dock.tsx" "$output/form-dock-edited.tsx" <<'PY'
from pathlib import Path
import sys
source, dest = map(Path, sys.argv[1:])
text = source.read_bytes()
before = b'testID={part("submit")}'
assert text.count(before) == 1
dest.write_bytes(text.replace(before, b'testID={part("submit-live-rebuild-proof")}'))
PY
printf '%s  %s\n' 67f351b876b0bfc9ea6410928ef3a53944ff7981fcdfa398489619802888c769 "$output/form-dock-edited.tsx" | sha256sum -c
for scenario in gallery form form-edit; do
  entry_mount=()
  form_mount=()
  if [[ $scenario != gallery ]]; then
    entry_mount+=(--ro-bind "$here/form-entry.tsx" "$app/gallery.tsx")
  fi
  if [[ $scenario == form-edit ]]; then
    form_mount+=(--ro-bind "$output/form-dock-edited.tsx" "$app/src/ui/form-dock.tsx")
  fi
  for engine in original rebuilt; do
    binary=$original
    [[ $engine != rebuilt ]] || binary=$rebuilt
    systemd-run --user --quiet --wait --pipe --collect -p CPUQuota=150% -p MemoryMax=3G -p MemorySwapMax=0 -p Nice=15 -p RuntimeMaxSec=120 \
      /usr/bin/bwrap --ro-bind / / --bind "$output" "$output" --unshare-net --proc /proc --dev /dev --tmpfs /tmp --die-with-parent \
      "${entry_mount[@]}" "${form_mount[@]}" --chdir "$app" --setenv RAYON_NUM_THREADS 2 \
      "$binary" "$app/gallery.tsx" "$description" "$output/$scenario-$engine" > "$output/$scenario-$engine.log" 2>&1
  done
done
python3 -B "$here/compare.py" "$output" > "$output/comparison.json"
