#!/usr/bin/env bash
# Build the ordinary server against a fixture registry without touching the
# developer's registry or generated files in the checkout.
set -euo pipefail
cd "$(dirname "$0")/../.."
exec unshare -Urm bash -eu -c '
  mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
  mkdir /tmp/opencode/original
  mount --bind ../extensions /tmp/opencode/original
  mount -t tmpfs -o mode=700 tmpfs ../extensions
  touch ../extensions/validate.mjs ../extensions/registry.json
  mkdir ../extensions/shelf
  mount --bind /tmp/opencode/original/validate.mjs ../extensions/validate.mjs
  mount --bind integration/guest-launch/builtins/registry.json ../extensions/registry.json
  mount --bind integration/guest-launch/builtins/shelf ../extensions/shelf
  bash dev.sh
'
