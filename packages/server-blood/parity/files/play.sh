#!/usr/bin/env bash
# One stand without network, the scenes on it, and the stand gone again.
#   files/play.sh <old checkout> <old,new> <result.json> [name=server ...] [-- options of run.ts]
set -euo pipefail
[[ ${1:-} && ${2:-} && ${3:-} ]] || { sed -n 2,3p "$0" >&2; exit 2; }
if [[ -z ${PARITY_ALONE:-} ]]; then exec env PARITY_ALONE=1 unshare -rn --kill-child "$0" "$@"; fi
ip link set lo up
here=$(cd "$(dirname "$0")/.." && pwd)
old=$1 pair=$2 result=$3; shift 3
binaries=()
while [[ $# -gt 0 && $1 != -- ]]; do binaries+=("$1"); shift; done
[[ ${1:-} != -- ]] || shift
state=$(mktemp -u "${TMPDIR:-/tmp}/files-state.XXXXXX.json")
PARITY_PERSON=1 bun "$here/stand.ts" "$state" "$old" "${binaries[@]}" & stand=$!
trap 'kill "$stand" 2>/dev/null || :; wait "$stand" 2>/dev/null || :' EXIT
for _ in $(seq 900); do [[ ! -f $state ]] || break; kill -0 "$stand"; sleep 0.1; done
rc=0
bun "$here/files/run.ts" "$state" "$pair" "$result" "$@" || rc=$?
exit "$rc"
