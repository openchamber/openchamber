#!/bin/sh
# Writes .nsh/zod, the zod the app bundles (nsh.json's alias): the installed
# one with tools/zod/build-on-use.patch. scripts/nsh runs it before every
# command. It takes no time when nothing changed.
set -eu

package="$(cd "$(dirname "$0")/.." && pwd -P)"
installed="$package/../../node_modules/zod"
patch="$package/tools/zod/build-on-use.patch"
out="$package/.nsh/zod"

[ -f "$installed/package.json" ] || { echo "run bun install at the repository root: zod is missing" >&2; exit 1; }
stamp="$(cat "$0" "$patch" "$installed/package.json" "$installed/v4/core/core.js" "$installed/v4/core/util.js" "$installed/v4/core/registries.js" "$installed/v4/core/schemas.js" | cksum)"
[ "$(cat "$out/.stamp" 2>/dev/null || true)" != "$stamp" ] || exit 0

mkdir -p "$package/.nsh"
next="$(mktemp -d "$package/.nsh/zod.XXXXXX")"
trap 'rm -rf "$next"' EXIT
(cd "$installed/" && find . -name '*.js' -not -path './src/*' -not -path './v3/*' -print | tar -cf - -T -) | tar -xf - -C "$next"
printf '{ "type": "module", "sideEffects": ["./compile.js"] }\n' > "$next/package.json"
patch -s -p1 -d "$next" < "$patch" || { echo "tools/zod/build-on-use.patch does not fit the installed zod" >&2; exit 1; }
# File by file and the stamp last: a command that bundles meanwhile never finds
# one missing, and what could not be replaced stops this one.
(cd "$next" && find . -type d) | while read -r dir; do mkdir -p "$out/$dir"; done
(cd "$next" && find . -type f) | while read -r file; do mv -f "$next/$file" "$out/$file"; done
printf '%s\n' "$stamp" > "$out/.stamp"
