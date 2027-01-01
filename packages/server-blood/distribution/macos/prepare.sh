#!/bin/bash
# Run in an offline Linux build namespace. Never patch the input or the checkout.
set -euo pipefail
umask 077
[[ $# == 5 && $(uname -sm) == 'Linux x86_64' ]] || {
  echo 'prepare.sh STAGE BLOOD-PKGS OFF-PACKAGE PACKAGE.JSON NEW-OUTPUT' >&2
  exit 2
}
here=$(cd "$(dirname "$0")" && pwd -P)
stage=$(realpath -e "$1")
cache=$(realpath -e "$2")
image=$(realpath -e "$3")
version=$(realpath -e "$4")
out=$(realpath -m "$5")
[[ ! -e $out && ! -L $5 && ! -e $stage/../web && ! -L $stage/../web ]]
[[ -s $stage/server/managed_local.blood && -s $stage/git/go.mod && -s $stage/domains/http/package.blood ]]
tmp=$(mktemp -d "$(dirname "$out")/.mac.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
root=$tmp/openchamber-mac
tree=$root/packages/server-blood
mkdir -p "$tree/.blood"
cp -R "$stage"/{domains,server,integration,git,package.lock,workspace.blood} "$tree/"
cp -R "$stage"/{include,isolated.sh,profile-guard.mjs,live-noexec.c.in} "$tree/"
cp -R "$stage/.blood/pkgs" "$tree/.blood/"
cp -R "$stage/.blood/pkgs" "$root/receipts"
cp "$cache"/.{git,tag,ws}-* "$root/receipts/"
bash "$here/../awslc.sh" "$root/receipts" macos-arm64
cp -R "$image"/{dist,data,packages/server-blood/node_modules,server/built-in-extensions} "$tree/"
cp "$here/mac.sh" "$root/"
cd "$tree"
find . -type f -name '*.orig' -delete
[[ -z $(find . -type l -print -quit) ]]
[[ ! -e node_modules/.oc-turns && ! -e node_modules/@openchamber/account-core ]]
[[ ! -e node_modules/@opencode/core/dist/chunks/oc-turns.mjs ]]
(cd node_modules/@opencode/core/dist/chunks && sha256sum --quiet --strict -c "$tree/integration/core-native/core-chunks.sha256")
# The stage must not carry a supervisor pin from a Linux build.
[[ ! -e include/owner_image.h ]]
jq -e '.extensions == []' built-in-extensions/registry.json
jq -e '{version: (.version | strings)}' "$version" > package.version.json
grep -Eo '\|[^|:"]+:[a-f0-9]{64}' include/oc_shell.inc |
  sed -E 's/^\|(.+):([a-f0-9]{64})$/\2  dist\/\1/' > "$tmp/ui.sha256"
grep -q '  dist/index\.html$' "$tmp/ui.sha256"
sha256sum --strict --quiet -c "$tmp/ui.sha256"
rm integration/native-workflow-host/src/transport.c integration/profile-handoff/build-guard.sh server/automation_vm.c
while IFS= read -r name; do
  [[ ! -e $name ]] || { echo "Darwin source collision: $name" >&2; exit 1; }
done < <(cd "$here/overlay" && find . -type f)
cp -R "$here/overlay/." .
mkdir "$root/voice"
(cd /voice && cp -R --parents espeak-ng-*/src phon/src espeak-ng-data sherpa/sherpa-onnx/c-api/c-api.h "$root/voice")
/usr/local/go/bin/go -C integration/mac-deps run . voice "$root/voice"
cd "$root"
export LC_ALL=C
find packages receipts voice mac.sh -type f -print0 | sort -z | xargs -0 sha256sum > FILES
sha256sum --quiet --strict -c FILES
sha256sum FILES
mv -T "$root" "$out"
