#!/usr/bin/env bash
# Offline Linux rehearsal using both channels' --local-split archives.
set -euo pipefail
[[ $# == 4 && $(uname -sm) == 'Linux x86_64' ]] || {
  echo 'Usage on Linux x64: bash scripts/check-blood-release.sh ARCHIVES STABLE CANARY BUILT_LEGACY_CHECKOUT' >&2
  exit 2
}
archives=$(realpath -e "$1")
stable=$2
canary=$3
legacy=$(realpath -e "$4")
test -s "$legacy/packages/web/build/bin/cli.js"
[[ $stable =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $canary =~ ^[0-9]+\.[0-9]+\.[0-9]+-canary\.[0-9]+\.[0-9]+$ ]]
cd "$(dirname "$0")/.."
status=0
for version in "$stable" "$canary"; do
  echo "Checking installed @openchamber/web@$version"
  VERSION="$version" RUNNER_TEMP="${RUNNER_TEMP:-${TMPDIR:-/tmp}}" \
    bash .github/actions/pack-npm/check-installed.sh "$archives" || {
      echo "Installed package check failed for $version" >&2
      status=1
    }
done
bash packages/server-blood/distribution/npm/check-lifecycle.sh "$archives" "$stable" "$canary" "$legacy" packages/web
echo 'Migration, update and rollback passed'
exit "$status"
