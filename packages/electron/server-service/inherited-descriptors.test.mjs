import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { INHERITED_DESCRIPTORS_ENV, listInheritableDescriptors } from './inherited-descriptors.mjs';

const moduleUrl = new URL('./inherited-descriptors.mjs', import.meta.url).href;

test('the server closes the descriptors the app handed down and keeps the files it opened itself', { skip: process.platform !== 'linux' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-descriptors-'));
  const shared = path.join(dir, 'app.asar');
  fs.writeFileSync(shared, 'archive');
  const held = fs.openSync(path.join(dir, 'LOCK'), 'w');
  const parentArchive = fs.openSync(shared, 'r');
  try {
    const program = `
      const fs = require('node:fs');
      const own = fs.openSync(${JSON.stringify(shared)}, 'r');
      import(${JSON.stringify(moduleUrl)}).then(({ closeInheritedDescriptors }) => {
        const closed = closeInheritedDescriptors();
        console.log(JSON.stringify({ closed, ownStillOpen: fs.readFileSync(own, 'utf8') === 'archive', envLeft: ${JSON.stringify(INHERITED_DESCRIPTORS_ENV)} in process.env }));
      });`;
    const result = spawnSync(process.execPath, ['-e', program], {
      stdio: ['ignore', 'pipe', 'inherit', held],
      env: { ...process.env, [INHERITED_DESCRIPTORS_ENV]: '3' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout.trim()), { closed: [3], ownStillOpen: true, envLeft: false });
  } finally {
    fs.closeSync(held);
    fs.closeSync(parentArchive);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the app lists only the descriptors a child would inherit', { skip: process.platform !== 'linux' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-descriptors-'));
  const ownFd = fs.openSync(path.join(dir, 'log'), 'a');
  try {
    const listed = listInheritableDescriptors();
    assert.ok(!listed.includes(ownFd));
    assert.ok(listed.every((fd) => fd > 2));
  } finally {
    fs.closeSync(ownFd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
