#!/usr/bin/env bash
# Only the migration test builds the historical release. Its checkout is
# separate from both the current source and the direct archive context.
set -euo pipefail
current=${1:?Usage: docker-migration.sh IMAGE}
reference=${2:-legacy-reference}
revision=cc3aa12a9c3dffddcc1dc313845407c6b20800d9
[[ $(git -C "$reference" rev-parse HEAD) == "$revision" ]]
legacy="oc-legacy:$(openssl rand -hex 8)"
trap 'docker image rm "$legacy" >/dev/null' EXIT
git -C "$reference" archive HEAD | docker build -t "$legacy" -
bash "$(dirname "$0")/docker-lifecycle.sh" --legacy "$legacy" "$current"
