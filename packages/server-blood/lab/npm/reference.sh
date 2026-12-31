#!/usr/bin/env bash
# reference.sh WORK NAME COMMIT: build the published JS server of COMMIT from this repository into WORK/NAME.
#   reference.sh WORK base cc3aa12a9c3dffddcc1dc313845407c6b20800d9   npm 2.12.1 baseline of check-inventory.mjs
#   reference.sh WORK main ee5b826bb2                                 upstream the Blood server follows
# Downloads the locked dependencies. Install scripts do not run.
set -euo pipefail
umask 022
repo=$(cd "$(dirname "$0")/../../../.." && pwd -P)
mkdir -p "${1:?work directory}"; out=$(cd "$1" && pwd -P)/${2:?name}; commit=${3:?commit}
export PATH="$HOME/.local/opt/bun-1.4.5:$PATH"
git -C "$repo" cat-file -e "$commit^{commit}" 2>/dev/null || git -C "$repo" fetch origin "$commit"
rm -rf "$out"; mkdir -p "$out"
git -C "$repo" archive "$commit" | tar -xf - -C "$out"
cd "$out"
bun install --frozen-lockfile --ignore-scripts > install.log 2>&1 || { tail -20 install.log; exit 1; }
{
  bun run --cwd packages/sdk build
  bun run --cwd packages/account-core build
  bun scripts/build-builtin-extensions.mjs
  cd packages/web
  /usr/bin/node scripts/build-server.mjs
  bun scripts/one-byte-source.mjs build/server
  bun scripts/bundle-server-runtime.mjs build/server
} > build.log 2>&1 || { tail -30 "$out/build.log"; exit 1; }
echo "reference $2 ready: $(find build/server -name '*.js' | wc -l) JS files"
