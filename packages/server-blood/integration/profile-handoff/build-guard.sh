#!/usr/bin/env bash
# Build the owner's native entry. It starts $BUN with $LOAD preloaded.
set -euo pipefail
src=$(realpath "$(dirname "$0")/guard")
out=$(realpath -m "$1")
blood=$(command -v "${BLOOD:-blood}")
[[ $BUN =~ ^/[a-zA-Z0-9._/-]+$ && $LOAD =~ ^/[a-zA-Z0-9._/-]+$ && ! -e $out ]]
[[ $BUN == /opt/openchamber/libexec/owner-bun && $LOAD == /opt/openchamber/packages/server-blood/load.cjs ]]
cd "$src"
export BLOOD_STD_SNAPSHOT=0 BLOOD_DB="$out.store" BLOOD_THREADS="${BLOOD_THREADS:-1}"
unset BLOOD_CC
"$blood" check
"$blood" lint
"$blood" test --release
"$blood" build ownerguard.main --release -o "$out"
chmod 500 "$out"
