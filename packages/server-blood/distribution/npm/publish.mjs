import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { targets } from './select.mjs';

const [version, tag] = process.argv.slice(2);
assert.match(version, /^\d+\.\d+\.\d+(-canary\.\d+\.\d+)?$/);
assert.equal(tag, version.includes('-canary.') ? 'canary' : 'latest');

const pending = [];
for (const key of targets) {
  const file = `./openchamber-web-${key}-${version}.tgz`;
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  const integrity = `sha512-${hash.digest('base64')}`;
  const spec = `@openchamber/web-${key}@${version}`;
  const result = spawnSync('npm', ['view', spec, 'dist.integrity'], { encoding: 'utf8' });
  if (result.status === 0) assert.equal(result.stdout.trim(), integrity, spec);
  else {
    assert.match(result.stderr, /\bE404\b/, `Unable to check ${spec}`);
    pending.push(file);
  }
}
for (const file of pending) {
  execFileSync('bun', ['publish', file, '--access', 'public', '--tag', tag], { stdio: 'inherit' });
}
