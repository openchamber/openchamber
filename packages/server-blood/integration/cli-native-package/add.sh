#!/usr/bin/env bash
# Add the native CLI to an unpacked OFF package built before the CLI was part
# of the archive. Older packages may have just the -native name.
set -euo pipefail
umask 077
here=$(realpath "$(dirname "$0")")
cd "${1:?unpacked OFF package}"
files=(bin/openchamber-native libexec/oc-cli-commands)
found=0
for file in "${files[@]}"; do
  if [[ -e $file || -L $file ]]; then found=$((found + 1)); fi
done
if ((found == 0)); then
  [[ ! -e bin/openchamber && ! -L bin/openchamber ]]
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  bash "$here/build.sh" "$work"
  for file in "${files[@]}"; do cp -- "$work/${file##*/}" "$file"; done
  sha256sum "${files[@]}" >> SHA256SUMS
fi
for file in "${files[@]}"; do
  [[ -f $file && -x $file && ! -L $file && $(cut -c67- SHA256SUMS | grep -Fxc "$file") == 1 ]] || {
    echo "Incomplete native CLI in the package: $file" >&2
    exit 1
  }
done
sha256sum --strict --quiet -c SHA256SUMS
if [[ ! -e bin/openchamber && ! -L bin/openchamber ]]; then
  cp -- bin/openchamber-native bin/openchamber
  sha256sum bin/openchamber >> SHA256SUMS
fi
[[ -f bin/openchamber && -x bin/openchamber && ! -L bin/openchamber &&
   $(cut -c67- SHA256SUMS | grep -Fxc bin/openchamber) == 1 ]]
cmp -- bin/openchamber-native bin/openchamber
sha256sum "${files[@]}"
