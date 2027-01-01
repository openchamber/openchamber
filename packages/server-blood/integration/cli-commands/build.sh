#!/bin/bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
mode=build
if [[ ${1:-} == --check ]]; then
  mode=check
  shift
fi
stage=$(realpath -m "${1:?stage directory}")
mkdir -p "$stage"
stage=$(realpath "$stage")
# Build from a private copy with the release version embedded.
work=$(mktemp -d "$stage/.occli-build.XXXXXX")
store=$(mktemp -d "$stage/.occli-store.XXXXXX")
trap 'rm -rf -- "$work" "$store"' EXIT
cp "$here"/*.blood "$here/package.lock" "$work/"
if [[ -f "$here/blood-lint.json" ]]; then cp "$here/blood-lint.json" "$work/"; fi
cp -R "$here/../../domains/http" "$work/http"
version=$(jq -er '.version' "$here/../../../../package.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+([-+][a-zA-Z0-9.+-]+)?$ ]]
printf 'namespace occli\n\npub fn version() -> str {\n    "%s".clone()\n}\n' "$version" > "$work/version.blood"
export BLOOD_DB="$store" BLOOD_STD_SNAPSHOT=0
if [[ $(uname -s) == Darwin ]]; then
  unset BLOOD_CC
fi
blood=${BLOOD:-blood}
if [[ $blood == blood && ! -x "$(command -v blood 2>/dev/null || true)" && -x "$HOME/.local/opt/blood-0.0.30/blood" ]]; then
  blood="$HOME/.local/opt/blood-0.0.30/blood"
fi
cd "$work"
if [[ $mode == check ]]; then
  "$blood" check
  # Lint the files this workspace owns. Helper tunnel files and the copied http
  # domain carry their own checks.
  "$blood" lint api.blood instances.blood qr.blood policy.blood fsutil.blood connect.blood host.blood update.blood main.blood connect_tests.blood update_tests.blood
  tests=(occli_tests.blood connect_tests.blood update_tests.blood)
  if [[ -f tunnel_tests.blood ]]; then tests+=(tunnel_tests.blood); fi
  "$blood" test "${tests[@]}"
else
  "$blood" build occli.main --release -o "$stage/oc-cli-commands"
fi
