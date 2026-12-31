#!/usr/bin/env bash
set -euo pipefail

# Test the exact archive used by both publishers, outside workspace resolution.
archive=$PWD/openchamber-sdk-$VERSION.tgz
test ! -e "$archive"
work=$(mktemp -d "$RUNNER_TEMP/sdk-consumer.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
npm pack ./packages/sdk --ignore-scripts --silent
test -s "$archive"
# Reuse the frozen install's dependency without consulting the registry.
zod=$(npm pack "$(realpath packages/sdk/node_modules/zod)" --ignore-scripts --silent --pack-destination "$work")
cd "$work"
npm install --offline --ignore-scripts --no-audit --no-fund "./$zod" "$archive"
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { OPENCHAMBER_SDK_API_VERSION } from '@openchamber/sdk';
import { parseManifest } from '@openchamber/sdk/schemas';
import { mountButton } from '@openchamber/sdk/ui';
assert.ok(Number.isInteger(OPENCHAMBER_SDK_API_VERSION));
assert.equal(typeof parseManifest, 'function');
assert.equal(typeof mountButton, 'function');
for (const name of ['index', 'schemas', 'ui/index']) {
  assert.ok(statSync(`node_modules/@openchamber/sdk/dist/${name}.d.ts`).size);
}
NODE
