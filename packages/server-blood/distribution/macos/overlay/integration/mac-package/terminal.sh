#!/bin/bash
# Real terminals and the processes they leave behind. Needs Blood 0.0.29 and a
# C compiler. RECEIPTS is the package cache that ships beside packages/.
#   terminal.sh RECEIPTS
set -euo pipefail
umask 077
receipts=$(cd "$1" && pwd -P)
cd "$(dirname "$0")/../.."
source integration/mac-package/limits.sh
key=$(printf '%s' "$(pwd -P)" | shasum -a 256 | cut -c1-16)
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/blood/$key/terminal"
export BLOOD_DB="$XDG_CACHE_HOME/store" BLOOD_STD_SNAPSHOT=0
mkdir -p "$XDG_CACHE_HOME/blood/v1"
pkgs=$XDG_CACHE_HOME/blood/v1/pkgs
if [[ ! -L $pkgs ]]; then ln -s "$receipts" "$pkgs"; fi
[[ $pkgs -ef $receipts ]]
"${BLOOD:-blood}" test octerminal --release | tee "$XDG_CACHE_HOME/log"
grep -q '^ok listed=0 picked=12 executed=12 passed=12 failed=0 skipped=0 refused=0$' "$XDG_CACHE_HOME/log"
echo "$(uname -sm): terminals passed"
