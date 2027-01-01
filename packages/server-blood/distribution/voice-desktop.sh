#!/bin/sh
set -eu
base=$(CDPATH= cd -P -- "$(dirname -- "$0")/.." && pwd -P)
umask 077
profile=${OPENCHAMBER_LOCAL_PROFILE:?}
dir=$profile/speech-models
test ! -L "$dir"
test -d "$dir" || mkdir "$dir"
if [ -x "$base/bin/opencode" ]; then
  export OPENCHAMBER_LOCAL_OPENCODE_BINARY="$base/bin/opencode"
fi
export OPENCHAMBER_LOCAL_DICTATION=native
exec "$base/bin/openchamber-server" "$@"
