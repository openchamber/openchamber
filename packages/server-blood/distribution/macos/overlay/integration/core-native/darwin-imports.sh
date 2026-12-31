#!/bin/bash
# Compare the open symbols of a Darwin core.node with darwin-imports.txt.
#   darwin-imports.sh IMAGE
# Two-level names say which library provides each symbol. Only the listed
# Node-API calls may stay open for the process that loads the image.
set -euo pipefail
export LC_ALL=C
list=$(dirname "$0")/darwin-imports.txt
fail() { printf 'core.node imports: %s\n' "$*" >&2; exit 1; }
undefined=$("${NM:-nm}" -mu "$1") || fail 'nm failed'
# A bound symbol names one library. Anything else, such as a flat namespace or
# a bad library ordinal, counts as neither bound nor open.
is_open='^ *\(undefined\) external ([^ ]+) \(dynamically looked up\)$'
is_bound='^ *\(undefined\) (weak )?external [^ ]+ \(from [A-Za-z0-9_.+-]+\)$'
open=() bound=0
while IFS= read -r line; do
  if [[ $line =~ $is_open ]]; then
    open+=("${BASH_REMATCH[1]}")
  elif [[ $line =~ $is_bound && $line != *'(from executable)' ]]; then
    bound=$((bound + 1))
  else
    fail "unexpected line: $line"
  fi
done <<< "$undefined"
found=$(printf '%s\n' ${open[@]+"${open[@]}"} | sort)
[[ $found == "$(sort "$list")" ]] || fail "open symbols differ from the list
$(diff "$list" <(printf '%s\n' "$found") || true)"
libraries=$("${OTOOL:-otool}" -L "$1") || fail 'otool failed'
stray=$(sed -e 1d -e 's/^[[:space:]]*//' -e 's/ (compatibility.*//' <<< "$libraries" | awk '
  $0 == "@rpath/core.node" || /^\/usr\/lib\// || /^\/System\/Library\// { next } { print }')
[[ -z $stray ]] || fail "library outside the system: $stray"
printf 'core.node imports: open=%s bound=%s\n' "${#open[@]}" "$bound"
