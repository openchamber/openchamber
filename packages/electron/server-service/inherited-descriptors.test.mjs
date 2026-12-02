import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('the server closes descriptors it inherited from the app and keeps its own', { skip: process.platform !== 'linux' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-descriptors-'));
  const held = fs.openSync(path.join(dir, 'LOCK'), 'w');
  try {
    const program = `import('${new URL('./inherited-descriptors.mjs', import.meta.url).href}').then(({ closeInheritedDescriptors }) => { console.log(JSON.stringify(closeInheritedDescriptors())); });`;
    const result = spawnSync(process.execPath, ['-e', program], { stdio: ['ignore', 'pipe', 'inherit', held], encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout.trim()), [3]);
  } finally {
    fs.closeSync(held);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
