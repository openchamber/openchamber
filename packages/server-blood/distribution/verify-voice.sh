#!/usr/bin/env bash
# Two sets of pins for the same voice sources: voice.sha256 for the libraries
# GCC of the development system builds, voice-release.sha256 for those of a kit.
set -euo pipefail
here=$(realpath "$(dirname "$0")")
if [[ -n ${NIX_BUILD_TOP:-} && -n ${OC_NIX_VOICE_MANIFEST:-} ]]; then
  cd "${1:?Expected staged voice SDK}"
  sha256sum --strict -c "$OC_NIX_VOICE_MANIFEST"
  exit
fi
cd "${1:?Expected staged voice SDK}"
cpu=${2:-$(uname -m)}
grep '  include/' "$here/voice.sha256" | sha256sum --strict -c -
if [[ $cpu == x86_64 ]] && sha256sum --strict --status -c "$here/voice.sha256" 2>/dev/null; then exit; fi
grep "^$cpu " "$here/voice-release.sha256" | cut -d' ' -f2- | sha256sum --strict -c - || {
  echo 'Built here:' >&2
  sha256sum lib/*.so | sed "s/^/$cpu /" >&2
  exit 1
}
