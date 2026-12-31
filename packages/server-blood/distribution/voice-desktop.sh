#!/bin/sh
set -eu
base=$(CDPATH= cd -P -- "$(dirname -- "$0")/.." && pwd -P)
(cd "$base/data" && sha256sum --quiet --strict -c SHA256SUMS)
umask 077
profile=${OPENCHAMBER_LOCAL_PROFILE:?}
for name in speech-models speech-inbox; do
  dir=$profile/$name
  test ! -L "$dir"
  test -d "$dir" || mkdir "$dir"
done
if [ -x "$base/bin/opencode" ]; then
  export OPENCHAMBER_LOCAL_OPENCODE_BINARY="$base/bin/opencode"
fi
export OPENCHAMBER_LOCAL_DICTATION=native
export OPENCHAMBER_LOCAL_DESKTOP_VOICE=embedded
exec "$base/bin/openchamber-server" "$@"
