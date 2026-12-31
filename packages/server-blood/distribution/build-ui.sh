#!/usr/bin/env bash
# Run in a private source export with the frozen workspace dependencies.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../.."
# Developer builds may refresh an output produced by this command. A clean
# export for distribution still refuses any pre-existing output.
if [[ ${1:-} == --refresh ]]; then
  shift
  if [[ -d dist && ! -L dist && -f ui-dist.sha256 && ! -L ui-dist.sha256 ]]; then
    sha256sum --strict --quiet -c ui-dist.sha256
    find dist -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | cmp ui-dist.sha256 -
    rm -r dist ui-dist.sha256
  fi
fi
for path in dist ui-dist.sha256; do
  if [[ -e $path || -L $path ]]; then
    echo "Expected a fresh UI output. Found $path" >&2
    exit 1
  fi
done

node node_modules/.bin/tsc -p packages/account-core/tsconfig.build.json
node node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json
mkdir dist
(
  cd packages/ui
  node --max-old-space-size=6144 node_modules/vite/bin/vite.js build browser --logLevel warn --outDir "$PWD/../../dist" "$@"
)
for file in index.html mobile.html mini-chat.html sw.js share-document.js; do
  [[ -s dist/$file ]] || { echo "Missing UI file: $file" >&2; exit 1; }
done
find dist -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > ui-dist.sha256
