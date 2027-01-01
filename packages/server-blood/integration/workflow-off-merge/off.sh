#!/bin/bash
# Release integrator only, inside distribution/with-stage.sh.
set -euo pipefail
umask 077
export GOMAXPROCS=1 GOFLAGS=-p=1 BLOOD_THREADS=1 BLOOD_JOBS=1 BLOOD_WORKERS=1
export BUN_INSTALL_CACHE_DIR=/src/cache OC_INDEPENDENT_BUILD=1 OC_PRIVATE_WORKFLOW=native
cd /src
[[ ! -e packages/web && ! -L packages/web && ! -e /output/off.tar.gz ]]
tar -xf core.tar.gz -C /work --exclude=node_modules/@openchamber/account-core
mkdir /work/source
cp -R package.json scripts packages node_modules ui-dist.sha256 /work/source/
cd /work/source
node node_modules/typescript/bin/tsc -p packages/sdk/tsconfig.build.json
cd packages/server-blood
archive=/tmp/opencode/off.tar.gz
bash distribution/build.sh --account /work/node_modules "$archive" /src/dist
mkdir /work/components
cd /work/components
tar -xf "$archive"
sha256sum --strict --quiet -c SHA256SUMS ACCOUNT.sha256
[[ ! -e packages/web && -x libexec/owner-bun && -x packages/server-blood/managed ]]
grep -Fx '  libexec/owner-bun' <(cut -c65- ACCOUNT.sha256)
jq -e '. == {version:1,extensions:[]}' server/built-in-extensions/registry.json
jq -e '.version=="2.7.0"' packages/server-blood/node_modules/@opencode/core/package.json
for name in server npm-owner oc-workflow-vm; do
  test -x "libexec/$name"
  grep -Fx "  libexec/$name" <(cut -c65- SHA256SUMS)
done
for name in bin/openchamber-native libexec/oc-cli-commands; do
  test -x "$name"
  grep -Fx "  $name" <(cut -c65- SHA256SUMS)
done
for name in oc-workflow-engine bun guest-packages; do
  [[ ! -e libexec/$name && ! -L libexec/$name ]]
  if grep -Fq "  libexec/$name" SHA256SUMS; then exit 1; fi
done
mv "$archive" /output/
sha256sum /output/off.tar.gz
