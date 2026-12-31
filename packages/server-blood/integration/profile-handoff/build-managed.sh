#!/usr/bin/env bash
# Run in an isolated, prepared Linux server workspace. Outputs are a pair:
# the native executable accepts only this installed supervisor image.
set -euo pipefail
umask 077
base=$(pwd -P)
cc=${CC:-cc}
blood=${BLOOD:-blood}
compiler=$(realpath "${BLOOD_CC:-$(command -v clang)}")
bun=$(realpath "${BUN:-$(command -v bun)}")
[[ $base =~ ^/[a-zA-Z0-9._/-]+$ && $compiler =~ ^/[a-zA-Z0-9._/-]+$ && $bun =~ ^/[a-zA-Z0-9._/-]+$ ]]
[[ -f server/main.blood && -f integration/core-native/build.sh ]]
[[ ! -e managed && ! -e main-server && ! -e managed-cc && ! -e owner-bun && ! -e core.node ]]
# The paired image must be an unpacked private copy, never the workspace cache.
[[ $base == /tmp/opencode/*/packages/server-blood && -f live-noexec.so ]]
sha256sum --quiet -c <<< 'c1cfbe5fa72f0b27bf85ebc2bf48729a6be4f5a6d6f28abada4b1d6defb6c08c  live-noexec.so'
chunks="$base/node_modules/@opencode/core/dist/chunks"
[[ ! -e $chunks/oc-turns.mjs && ! -L $chunks/oc-turns.mjs ]]
(cd "$chunks" && sha256sum --strict --quiet -c "$base/integration/core-native/core-chunks.sha256")
[[ ! -e load.cjs ]]
install -m 444 integration/core-native/load.cjs load.cjs
BLOOD="$blood" bash integration/core-native/build.sh "$PWD"
base=/opt/openchamber/packages/server-blood
bun=/opt/openchamber/libexec/owner-bun
BLOOD="$blood" BUN="$bun" LOAD="$base/load.cjs" bash integration/profile-handoff/build-guard.sh "$PWD/owner-bun"
flags=(-Wall -Wextra -Werror -Idomains/ocruntimebinding
    -DOC_MANAGED_OWNER -DOC_TRUSTED_LAUNCH -DOC_LAUNCH_PROOF -DOC_MANAGED_UNLOCK -DOC_MANAGED_DELIVERY -DOC_PAIRED_CORE -DOC_PROMPT_OWNER
    "-DOC_BUN=\"$base/owner-bun\"" "-DOC_RUNTIME=\"$base/node_modules/@opencode/core/dist/instance.js\""
    "-DOC_NATIVE=\"/opt/openchamber/libexec/server\"")
"$cc" "${flags[@]}" integration/profile-handoff/{supervisor,policy-writer,policy-channel}.c \
    domains/ocruntimebinding/registry.c integration/policy-owner/policy-owner.c -lsqlite3 -o managed
chmod 500 managed
digest=$(sha256sum managed | cut -d' ' -f1)
cat >include/owner_image.h <<EOF
#define OC_OWNER_IMAGE "$base/managed"
#define OC_OWNER_SHA256 "$digest"
EOF
if [[ ${1:-} == --prepare-only ]]; then exit 0; fi
TIMEFORMAT='server.main --release: %3R seconds'
time BLOOD_CC="$compiler" "$blood" build server.main --release -o main-server
sha256sum managed main-server
