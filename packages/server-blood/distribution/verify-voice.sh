#!/usr/bin/env bash
set -euo pipefail
manifest=$(realpath "$(dirname "$0")/voice.sha256")
if [[ -n ${NIX_BUILD_TOP:-} && -n ${OC_NIX_VOICE_MANIFEST:-} ]]; then
  manifest=$OC_NIX_VOICE_MANIFEST
fi
cd "${1:?Expected staged voice SDK}"
if [[ $(uname -m) == aarch64 || ${2:-} == aarch64 ]]; then
  # Keep the header pins and the exact binary inventory. ARM builds have
  # different library bytes, pinned together by the release operator.
  pin=${OC_VOICE_ARM64_SHA256:?Missing arm64 voice SDK library digest}
  [[ $pin =~ ^[0-9a-f]{64}$ ]]
  grep '  include/' "$manifest" | sha256sum --strict -c -
  digest=$(awk '$2 ~ /^lib\// {print $2}' "$manifest" | xargs sha256sum | sha256sum)
  [[ ${digest%% *} == "$pin" ]] || { echo 'Unexpected arm64 voice SDK' >&2; exit 1; }
else
  sha256sum --strict -c "$manifest"
fi
