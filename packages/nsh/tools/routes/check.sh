#!/bin/sh
set -eu

here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
root=$(CDPATH='' cd "$here/../../../.." && pwd)
calls=$(mktemp "${TMPDIR:-/tmp}/openchamber-route-calls.XXXXXX")
trap 'rm -f "$calls"' EXIT

cd "$root"
node "$here/extract.mts" > "$calls"
node "$here/manifest.mts" "$calls" --check
node "$here/rust.mjs" --check
