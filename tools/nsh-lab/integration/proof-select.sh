#!/bin/sh
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
bun=${NSH_LAB_BUN:-$(python3 "$root/machine.py" local proof)/tools/.bun/bin/bun}
exec "$bun" "$root/proof-select.mjs"
