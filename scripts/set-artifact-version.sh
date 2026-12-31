#!/usr/bin/env bash
# Keep the portable UI producer and its consumers on the same app version.
set -euo pipefail

version=${1:?expected app version}
workspaces=(--workspace @openchamber/ui)
case ${2:-} in
  desktop) workspaces+=(--workspace @openchamber/electron) ;;
  mobile) ;;
  *) echo "Expected desktop or mobile" >&2; exit 2 ;;
esac
if [[ ${OPENCHAMBER_RUNTIME:-} != blood && -f packages/web/package.json ]]; then
  workspaces+=(--workspace @openchamber/web)
fi
npm pkg set version="$version" "${workspaces[@]}" --include-workspace-root
