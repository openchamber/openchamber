#!/bin/bash
set -euo pipefail
stage=$(realpath "$1")
cd "$(dirname "$0")/owner"
export BLOOD_DB="$stage/npm-store" BLOOD_STD_SNAPSHOT=0
if [[ $(uname -s) == Darwin ]]; then
  unset BLOOD_CC
fi
"${BLOOD:-blood}" build npmowner.main --release -o "$stage/npm-owner"
