#!/usr/bin/env bash
set -euo pipefail
umask 077
work=$(mktemp -d "$RUNNER_TEMP/npm-check.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
prefix=$work/installed
archives=$(realpath "${1:-.}")
export HOME=$work/home
mkdir "$HOME"
install=(npm install -g --prefix "$prefix" --offline --no-audit --no-fund)
"${install[@]}" "$archives/openchamber-web-linux-x64-$VERSION.tgz"
"${install[@]}" --omit=optional --allow-scripts=@openchamber/web "$archives/openchamber-web-$VERSION.tgz"
test "$("$prefix/bin/openchamber" --version)" = "$VERSION"

consumer=$PWD/packages/server-blood/distribution/npm/check-api.mjs
export SHARED_LIB=$PWD/packages/host-shared/lib
cd "$prefix/lib"
exports_status=0
node --input-type=module < "${consumer%/*}/check-exports.mjs" || exports_status=1
node "${consumer%/*}/check-inventory.mjs" "$PWD" > "$work/missing" || {
  head -n 10 "$work/missing" >&2
  sha256sum "$work/missing" >&2
  exports_status=1
}
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as api from '@openchamber/web';
import { startWebUiServer } from '@openchamber/web/server/index.js';
import { createDesktopLocalClientToken } from '@openchamber/web/server/lib/client-auth/desktop-local-token.js';
assert.equal(api.startWebUiServer, startWebUiServer);
assert.equal(api.parseArgs(['--port=4321']).port, 4321);
assert.ok(createDesktopLocalClientToken().startsWith('oc_client_desktop_'));
for (const key of ['gracefulShutdown', 'setupProxy', 'restartOpenCode', 'startWebUiServer', 'parseArgs']) {
  assert.equal(typeof api[key], 'function', key);
}
for (const file of readdirSync(process.env.SHARED_LIB, { recursive: true })) {
  if (!file.endsWith('.ts') || /\.(test|spec|fixture)\.|(^|\/)test-support\//.test(file)) continue;
  const paths = file.endsWith('.d.ts') ? [file] : [file.replace(/\.ts$/, '.js'), file.replace(/\.ts$/, '.d.ts')];
  for (const path of paths) {
    const url = import.meta.resolve(`@openchamber/web/server/lib/${path}`);
    // A type-only module can legitimately emit an empty JS file.
    assert.ok(statSync(fileURLToPath(url)).isFile(), path);
  }
}
NODE

# Core launches /usr/bin/node. Mount setup-node's executable only inside
# this private namespace. The consumer checks every listening socket.
bwrap --unshare-all --die-with-parent --clearenv --ro-bind /usr /usr \
  --ro-bind "$(realpath "$(command -v node)")" "$(realpath /usr/bin/node)" \
  --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin \
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /home --dir /home/test \
  --ro-bind "$prefix" /installed --chdir /installed/lib \
  --setenv HOME /home/test --setenv OC_EMBEDDED_TEST_HOME /home/test \
  --setenv OC_EMBEDDED_TEST_ADDRESS 192.0.2.1 --setenv PATH /usr/bin:/bin:/usr/sbin \
  unshare -Urn sh -ec 'ip link set lo up && ip addr add 192.0.2.1/32 dev lo && exec node --input-type=module' \
  < "$consumer"
exit "$exports_status"
