#!/bin/bash
set -euo pipefail
out=$1
[[ $out == /* && ! -e $out && $BUN =~ ^/[a-zA-Z0-9._/-]+$ && $LOAD =~ ^/[a-zA-Z0-9._/-]+$ ]]
cd "$(dirname "$0")/guard"
printf '"%s", "%s"\n' "$BUN" "$LOAD" > owner_paths.inc
export BLOOD_DB="$out.store" BLOOD_STD_SNAPSHOT=0
unset BLOOD_CC
"${BLOOD:-blood}" test --release
"${BLOOD:-blood}" build ownerguard.main --release -o "$out"
chmod 500 "$out"
