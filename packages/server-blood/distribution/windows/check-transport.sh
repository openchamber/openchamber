#!/bin/bash
# The standalone transport owns the server Go exports, discovery and Windows buffer release.
set -euo pipefail
here=$(realpath -e "$(dirname "$0")")
root=$(realpath -e "$here/../..")
required=$(awk '$1 == "//export" {print $2}' "$root"/server/{external_core,git_fetch,git_ssh,theme_http,place,project_context,push_move_lock,push_profile,push_provider,push_relay,push_wire,space_io}.go \
  "$root/integration/git-live-sdk/transport.go" "$here/git-transport/buffer_windows.go")
missing=()
for name in $required; do
  if ! grep -Fxq "  $name" "$1" || ! grep -Eq "^extern .* $name\\(" "$2"; then
    missing+=("$name")
  fi
done
if (( ${#missing[@]} )); then
  echo "Incomplete Windows transport DLL or header: ${missing[*]}" >&2
  exit 1
fi
