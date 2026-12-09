#!/bin/sh
set -eu

MAX_BYTES="${MAX_BYTES:-1048576}"
KEEP="${KEEP:-5}"

rotate_one() {
  path="$1"
  [ -f "$path" ] || return 0
  size=$(wc -c < "$path" | tr -d ' ')
  [ "$size" -ge "$MAX_BYTES" ] || return 0
  i="$KEEP"
  while [ "$i" -ge 1 ]; do
    old="$path.$i"
    new="$path.$((i + 1))"
    if [ -f "$old" ]; then
      if [ "$i" -eq "$KEEP" ]; then
        rm -f "$old"
      else
        mv -f "$old" "$new"
      fi
    fi
    i=$((i - 1))
  done
  mv -f "$path" "$path.1"
  : > "$path"
  echo "rotated: $path"
}

for path in "$@"; do
  rotate_one "$path"
done
